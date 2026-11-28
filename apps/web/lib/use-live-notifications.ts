'use client';

import { useCallback, useEffect, useState } from 'react';
import { SESSION_EVENT, readToken } from '@gtour/utils';
import type { NotificationDto } from '@gtour/utils';
import {
  NOTIFICATION_EVENT,
  NOTIFICATION_READY_EVENT,
  fetchNotificationSummary,
  markAllNotificationsRead,
  markNotificationRead,
  notificationStreamUrl,
} from '@/lib/notifications';
import {
  SOUND_PREFERENCE_KEY,
  isSoundEnabled,
  playChime,
  unlockChime,
} from '@/lib/notification-sound';

/**
 * Live notification state for the header bell.
 *
 * Three things are deliberately kept separate: the unread count, which the stream
 * pushes and the summary endpoint seeds, the chime, which depends on a user
 * gesture having happened, and the connection itself, which is a single module
 * singleton. A notification that arrived while the tab was closed is therefore
 * visible in the badge but never makes a noise on load — the chime is reserved
 * for events that happen while the traveller is looking.
 *
 * The singleton matters. The header renders the bell twice, once for the desktop
 * bar and once for the mobile drawer, and each copy would otherwise open its own
 * `EventSource`. Two streams mean the badge climbs by two per event and the
 * chime fires twice, so the connection and its state live outside React and every
 * mounted bell subscribes to that one store.
 */

export interface LiveNotifications {
  unread: number;
  items: NotificationDto[];
  connected: boolean;
  soundEnabled: boolean;
  toggleSound: () => void;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  refresh: () => Promise<void>;
}

const MAX_ITEMS = 20;

export interface LiveNotificationsState {
  unread: number;
  items: NotificationDto[];
  connected: boolean;
  soundEnabled: boolean;
}

type Listener = (state: LiveNotificationsState) => void;

/**
 * The shared connection. Module scope rather than React state on purpose: it
 * survives re-renders, is created once per browser tab, and can be read
 * synchronously by a bell that mounts late without waiting for a round trip.
 */
let state: LiveNotificationsState = {
  unread: 0,
  items: [],
  connected: false,
  soundEnabled: true,
};

const listeners = new Set<Listener>();
let source: EventSource | null = null;
let started = false;
/** Set once the stream has reported ready, so a reconnect replay stays silent. */
let readyOnce = false;
let refreshInFlight: Promise<void> | null = null;

function emit(patch: Partial<LiveNotificationsState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener(state);
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Refetches the summary. Concurrent callers share one request, because the
 * session-change listener and the post-read resync can both fire at once.
 */
function refresh(): Promise<void> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const summary = await fetchNotificationSummary();
      emit({ unread: summary.unread, items: summary.items });
    } catch {
      // A failed poll leaves the last known count in place; the stream will
      // correct it on the next event.
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/** Opens the stream. Safe to call repeatedly; only the first call connects. */
function connect(): void {
  if (started) return;
  started = true;

  void refresh();

  const url = notificationStreamUrl(readToken());
  if (!url) return;

  source = new EventSource(url);

  source.addEventListener(NOTIFICATION_READY_EVENT, (event) => {
    emit({ connected: true });
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as { unread?: number };
      if (typeof payload.unread === 'number') emit({ unread: payload.unread });
    } catch {
      // A malformed frame is not worth dropping the stream over.
    }
  });

  source.addEventListener(NOTIFICATION_EVENT, (event) => {
    try {
      const notification = JSON.parse((event as MessageEvent<string>).data) as NotificationDto;

      emit({
        items: [notification, ...state.items].slice(0, MAX_ITEMS),
        unread: notification.read_at ? state.unread : state.unread + 1,
      });

      // Only chime for events that need a response, and only once the stream has
      // reported ready, so the replay on reconnect is silent.
      if (readyOnce && notification.actionable && isSoundEnabled()) {
        playChime({ urgent: true });
      }
      readyOnce = true;
    } catch {
      // Ignore unparseable frames.
    }
  });

  source.addEventListener('open', () => {
    readyOnce = true;
  });

  source.addEventListener('error', () => emit({ connected: false }));
}

/**
 * Drops the connection and the cached state. Called on sign-out, where keeping
 * the previous account's badge on screen would leak what they had waiting.
 */
function reset(): void {
  source?.close();
  source = null;
  started = false;
  readyOnce = false;
  emit({ unread: 0, items: [], connected: false });
}

/**
 * Browsers only allow audio to start from a user gesture, so the context is
 * unlocked on the first interaction anywhere in the app. Without this the chime
 * would stay silent for a traveller who never touches the bell.
 */
function armChimeUnlock(): void {
  const unlock = () => {
    unlockChime();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };

  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

/** Test seam: forget the singleton so each case starts from a cold tab. */
export function resetLiveNotifications(): void {
  source?.close();
  source = null;
  started = false;
  readyOnce = false;
  refreshInFlight = null;
  listeners.clear();
  state = { unread: 0, items: [], connected: false, soundEnabled: true };
}

export function useLiveNotifications(enabled: boolean): LiveNotifications {
  const [snapshot, setSnapshot] = useState<LiveNotificationsState>(state);

  useEffect(() => subscribe(setSnapshot), []);

  useEffect(() => {
    emit({ soundEnabled: isSoundEnabled() });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    connect();
    armChimeUnlock();
  }, [enabled]);

  // Signing out must never leave the previous account's badge behind, and
  // signing in must reconnect with the new token.
  useEffect(() => {
    const onSessionChange = () => {
      if (readToken()) {
        if (enabled) {
          reset();
          connect();
        }
      } else {
        reset();
      }
    };

    window.addEventListener(SESSION_EVENT, onSessionChange);
    return () => window.removeEventListener(SESSION_EVENT, onSessionChange);
  }, [enabled]);

  // A signed-in tab that lands on an auth page mounts the hook disabled, so the
  // first bell that does enable it is responsible for opening the stream.
  useEffect(() => {
    if (!enabled) return;
    connect();
  }, [enabled]);

  const toggleSound = useCallback(() => {
    const next = !state.soundEnabled;
    window.localStorage.setItem(SOUND_PREFERENCE_KEY, next ? 'on' : 'off');
    emit({ soundEnabled: next });

    // Toggling on is itself a gesture, so this is the natural moment to start
    // audio and play one sample note confirming the choice.
    if (next) {
      unlockChime();
      playChime({ urgent: false, force: true });
    }
  }, []);

  const markRead = useCallback(async (id: string) => {
    // Only an unread row counts towards the badge: clicking one that was already
    // read must not decrement it a second time. Read before the optimistic write,
    // which is what marks the row read.
    const wasUnread = state.items.some((item) => item._id === id && !item.read_at);
    const readAt = new Date().toISOString();

    // Optimistic: the badge must react instantly, and the stream would only
    // confirm what the click already decided.
    emit({
      items: state.items.map((item) =>
        item._id === id && !item.read_at ? { ...item, read_at: readAt } : item,
      ),
      unread: wasUnread ? Math.max(0, state.unread - 1) : state.unread,
    });

    try {
      await markNotificationRead(id);
    } catch {
      void refresh();
    }
  }, []);

  const markAllRead = useCallback(async () => {
    const readAt = new Date().toISOString();
    emit({
      items: state.items.map((item) => (item.read_at ? item : { ...item, read_at: readAt })),
      unread: 0,
    });

    try {
      await markAllNotificationsRead();
    } catch {
      void refresh();
    }
  }, []);

  return {
    unread: snapshot.unread,
    items: snapshot.items,
    connected: snapshot.connected,
    soundEnabled: snapshot.soundEnabled,
    toggleSound,
    markRead,
    markAllRead,
    refresh,
  };
}