'use client';

/**
 * The notification chime.
 *
 * Synthesised with the Web Audio API rather than shipped as an audio file: the
 * app has no media assets, one oscillator pair is a couple of hundred bytes of
 * code, and it cannot 404 or be blocked by a missing static route.
 *
 * Browsers refuse to start an AudioContext until the user has interacted with the
 * page, so the context is created lazily on the first chime attempt and
 * `unlockChime()` is wired to the first real gesture. Until then a chime is
 * silently dropped rather than queued — a burst of alerts arriving before the
 * first tap should not all fire at once when it lands.
 */

export const SOUND_PREFERENCE_KEY = 'gtour.notifications.sound';

let context: AudioContext | null = null;
let unlocked = false;

type AudioContextCtor = typeof AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  return ctor ?? null;
}

/** Whether the user wants sound at all. Defaults to on. */
export function isSoundEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(SOUND_PREFERENCE_KEY) !== 'off';
}

export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SOUND_PREFERENCE_KEY, enabled ? 'on' : 'off');
}

/** Whether the browser has let us start audio yet. */
export function isChimeUnlocked(): boolean {
  return unlocked;
}

/**
 * Starts (or resumes) the audio context. Safe to call repeatedly, and intended to
 * be attached to the first pointer or key event.
 */
export function unlockChime(): void {
  if (typeof window === 'undefined') return;

  const Ctor = audioContextCtor();
  if (!Ctor) return;

  try {
    context = context ?? new Ctor();

    if (context.state === 'suspended') {
      // `resume()` only takes effect once the gesture has been processed, which
      // is why the flag is flipped in the continuation rather than here.
      const resuming = context;
      void resuming
        .resume()
        .then(() => {
          if (context === resuming) unlocked = resuming.state === 'running';
        })
        .catch(() => {
          // Autoplay still blocked: the chime stays inert.
        });
    }

    if (context.state === 'running') unlocked = true;
  } catch {
    // A browser with audio disabled: leave the chime inert.
  }
}

export interface ChimeOptions {
  /** Two notes for something informational, three for something actionable. */
  urgent?: boolean;
  /** Overrides the stored preference; tests use this. */
  force?: boolean;
}

/**
 * Plays the chime. Returns whether a sound was actually produced, which makes the
 * gesture/sound rules testable without an audio device.
 */
export function playChime(options: ChimeOptions = {}): boolean {
  if (typeof window === 'undefined') return false;
  if (!options.force && !isSoundEnabled()) return false;

  if (!unlocked) unlockChime();
  if (!context || context.state === 'closed') return false;

  // A context that is still suspended means no gesture has happened yet; starting
  // a note now would be silently discarded by the browser.
  if (context.state !== 'running') return false;

  const now = context.currentTime;
  const notes = options.urgent ? [880, 1174.66, 1567.98] : [659.25, 987.77];

  notes.forEach((frequency, index) => {
    const start = now + index * 0.12;
    const gain = context!.createGain();
    const oscillator = context!.createOscillator();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, start);

    // A short attack and exponential decay reads as a soft "ding" instead of a
    // click, and stops the note abruptly enough that a second alert is distinct.
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);

    oscillator.connect(gain);
    gain.connect(context!.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.32);
  });

  return true;
}

/** Test seam: forget the cached context between cases. */
export function resetChime(): void {
  context = null;
  unlocked = false;
}
