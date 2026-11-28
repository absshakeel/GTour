import { act, renderHook, waitFor } from '@testing-library/react';
import { SESSION_EVENT, TOKEN_STORAGE_KEY } from '@gtour/utils';
import type { NotificationDto } from '@gtour/utils';
import { resetLiveNotifications, useLiveNotifications } from '@/lib/use-live-notifications';

/**
 * The hooked bell state.
 *
 * Three behaviours matter enough to pin down: the badge is seeded from the
 * summary before any event arrives, marking read drops it immediately rather than
 * waiting for the round trip, and a failed write resyncs instead of leaving a
 * badge that lies about the server.
 */

jest.mock('@/lib/notifications', () => ({
  NOTIFICATION_EVENT: 'notification',
  NOTIFICATION_READY_EVENT: 'ready',
  fetchNotificationSummary: jest.fn(),
  markNotificationRead: jest.fn(),
  markAllNotificationsRead: jest.fn(),
  notificationStreamUrl: jest.fn(() => 'https://api.test/notifications/stream?token=t'),
}));

jest.mock('@/lib/notification-sound', () => ({
  ...jest.requireActual('@/lib/notification-sound'),
  playChime: jest.fn(),
  unlockChime: jest.fn(),
  isSoundEnabled: jest.fn(() => true),
}));

/** Minimal stand-in for the browser EventSource the hook opens. */
class FakeEventSource {
  static latest: FakeEventSource | null = null;
  static instances: FakeEventSource[] = [];

  listeners = new Map<string, ((event: unknown) => void)[]>();
  closed = false;

  constructor(public url: string) {
    FakeEventSource.latest = this;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  /** Fires a frame the way the server would. */
  emit(type: string, data: unknown) {
    const event = { data: JSON.stringify(data) };
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

const notifications = jest.requireMock('@/lib/notifications') as {
  fetchNotificationSummary: jest.Mock;
  markNotificationRead: jest.Mock;
  markAllNotificationsRead: jest.Mock;
};

const sound = jest.requireMock('@/lib/notification-sound') as { playChime: jest.Mock };

function item(id: string, overrides: Partial<NotificationDto> = {}): NotificationDto {
  return {
    _id: id,
    user_id: 'u1',
    type: 'booking_created' as NotificationDto['type'],
    title: `Title ${id}`,
    body: 'Body',
    actionable: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('useLiveNotifications', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(TOKEN_STORAGE_KEY, 'token-1');
    notifications.fetchNotificationSummary.mockReset();
    notifications.markNotificationRead.mockReset();
    notifications.markAllNotificationsRead.mockReset();
    notifications.fetchNotificationSummary.mockResolvedValue({ success: true, unread: 0, items: [] });
    sound.playChime.mockReset();
    notifications.markNotificationRead.mockResolvedValue(item('a'));
    notifications.markAllNotificationsRead.mockResolvedValue(1);
    FakeEventSource.instances = [];
    FakeEventSource.latest = null;
    (window as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
    resetLiveNotifications();
  });

  it('seeds the badge and preview from the summary call', async () => {
    notifications.fetchNotificationSummary.mockResolvedValue({
      success: true,
      unread: 4,
      items: [item('a'), item('b')],
    });

    const { result } = renderHook(() => useLiveNotifications(true));

    await waitFor(() => expect(result.current.unread).toBe(4));
    expect(result.current.items.map((row) => row._id)).toEqual(['a', 'b']);
  });

  it('does not connect while there is no session', () => {
    renderHook(() => useLiveNotifications(false));

    expect(FakeEventSource.latest).toBeNull();
    expect(notifications.fetchNotificationSummary).not.toHaveBeenCalled();
  });

  it('prepends live events, bumps the badge and reports connected', async () => {
    const { result } = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(FakeEventSource.latest).not.toBeNull());

    act(() => {
      FakeEventSource.latest?.emit('ready', { unread: 2, subscribers: 1 });
    });
    await waitFor(() => expect(result.current.connected).toBe(true));
    expect(result.current.unread).toBe(2);

    act(() => {
      FakeEventSource.latest?.emit('notification', item('live'));
    });
    await waitFor(() => expect(result.current.items[0]?._id).toBe('live'));
    expect(result.current.unread).toBe(3);
  });

  it('leaves the badge alone for an event that is already read', async () => {
    const { result } = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(FakeEventSource.latest).not.toBeNull());

    act(() => {
      FakeEventSource.latest?.emit('ready', { unread: 1, subscribers: 1 });
      FakeEventSource.latest?.emit(
        'notification',
        item('old', { read_at: '2026-01-01T00:00:00.000Z' }),
      );
    });

    await waitFor(() => expect(result.current.items[0]?._id).toBe('old'));
    expect(result.current.unread).toBe(1);
  });

  it('caps the preview at twenty rows', async () => {
    notifications.fetchNotificationSummary.mockResolvedValue({
      success: true,
      unread: 0,
      items: Array.from({ length: 20 }, (_, index) => item(`seed-${index}`)),
    });

    const { result } = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(result.current.items).toHaveLength(20));

    act(() => {
      FakeEventSource.latest?.emit('notification', item('newest'));
    });

    await waitFor(() => expect(result.current.items[0]?._id).toBe('newest'));
    expect(result.current.items).toHaveLength(20);
    expect(result.current.items.some((row) => row._id === 'seed-19')).toBe(false);
  });

  it('drops the badge immediately when a row is marked read', async () => {
    notifications.fetchNotificationSummary.mockResolvedValue({
      success: true,
      unread: 2,
      items: [item('a'), item('b')],
    });

    const { result } = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(result.current.unread).toBe(2));

    await act(async () => {
      await result.current.markRead('a');
    });

    expect(notifications.markNotificationRead).toHaveBeenCalledWith('a');
    expect(result.current.unread).toBe(1);
    expect(result.current.items.find((row) => row._id === 'a')?.read_at).toBeDefined();
  });

  it('never double-counts a row that was already read', async () => {
    notifications.fetchNotificationSummary.mockResolvedValue({
      success: true,
      unread: 1,
      items: [item('a', { read_at: '2026-01-01T00:00:00.000Z' })],
    });

    const { result } = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(result.current.unread).toBe(1));

    await act(async () => {
      await result.current.markRead('a');
    });

    expect(result.current.unread).toBe(1);
  });

  it('resyncs with the server when a read fails', async () => {
    notifications.fetchNotificationSummary.mockResolvedValue({
      success: true,
      unread: 1,
      items: [item('a')],
    });
    notifications.markNotificationRead.mockRejectedValue(new Error('offline'));

    const { result } = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(result.current.unread).toBe(1));

    notifications.fetchNotificationSummary.mockResolvedValue({
      success: true,
      unread: 7,
      items: [item('a')],
    });

    await act(async () => {
      await result.current.markRead('a');
    });

    await waitFor(() => expect(result.current.unread).toBe(7));
  });

  it('clears everything and resyncs when mark-all fails', async () => {
    notifications.fetchNotificationSummary.mockResolvedValue({
      success: true,
      unread: 3,
      items: [item('a'), item('b'), item('c')],
    });
    notifications.markAllNotificationsRead.mockRejectedValue(new Error('offline'));

    const { result } = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(result.current.unread).toBe(3));

    notifications.fetchNotificationSummary.mockResolvedValue({
      success: true,
      unread: 3,
      items: [item('a')],
    });

    // `markAllRead` clears the list optimistically and then resyncs, so the
    // assertion is on the resynced slice rather than a transient paint.
    await act(async () => {
      await result.current.markAllRead();
    });

    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(result.current.unread).toBe(3);
  });

  it('persists and reports the sound preference', async () => {
    const { result } = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(result.current.soundEnabled).toBe(true));

    act(() => result.current.toggleSound());

    expect(result.current.soundEnabled).toBe(false);
    expect(window.localStorage.getItem('gtour.notifications.sound')).toBe('off');
  });

  /**
   * The header renders the bell for the desktop bar and again inside the mobile
   * drawer. Both copies mount this hook, and a per-hook connection meant two
   * streams: the badge climbed by two per event and the chime fired twice.
   */
  it('opens a single stream while the bell is mounted more than once', async () => {
    const desktop = renderHook(() => useLiveNotifications(true));
    const mobile = renderHook(() => useLiveNotifications(true));

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));

    act(() => {
      FakeEventSource.latest?.emit('ready', { unread: 1, subscribers: 1 });
      FakeEventSource.latest?.emit('notification', item('live'));
    });

    await waitFor(() => expect(desktop.result.current.unread).toBe(2));
    // Both copies read the same store, so they cannot disagree.
    expect(mobile.result.current.unread).toBe(2);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('does not reconnect when a second bell mounts later', async () => {
    const desktop = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));

    const mobile = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(mobile.result.current.connected).toBe(false));

    expect(desktop.result.current.unread).toBe(0);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('rings once for an actionable event while both bells are mounted', async () => {
    renderHook(() => useLiveNotifications(true));
    renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));

    act(() => {
      FakeEventSource.latest?.emit('open', {});
      FakeEventSource.latest?.emit('ready', { unread: 0, subscribers: 1 });
      FakeEventSource.latest?.emit('notification', item('needs-action', { actionable: true }));
      FakeEventSource.latest?.emit('notification', item('fyi', { actionable: false }));
    });

    expect(sound.playChime).toHaveBeenCalledTimes(1);
    expect(sound.playChime).toHaveBeenCalledWith({ urgent: true });
  });

  it('clears the badge and closes the stream on sign-out', async () => {
    const { result } = renderHook(() => useLiveNotifications(true));
    await waitFor(() => expect(FakeEventSource.latest).not.toBeNull());

    act(() => {
      FakeEventSource.latest?.emit('ready', { unread: 3, subscribers: 1 });
    });
    await waitFor(() => expect(result.current.unread).toBe(3));

    notifications.fetchNotificationSummary.mockResolvedValue({ success: true, unread: 0, items: [] });
    sound.playChime.mockReset();
    act(() => {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.dispatchEvent(new Event(SESSION_EVENT));
    });

    await waitFor(() => expect(result.current.unread).toBe(0));
    expect(FakeEventSource.latest?.closed).toBe(true);
  });
});
