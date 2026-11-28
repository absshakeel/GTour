import {
  SOUND_PREFERENCE_KEY,
  isChimeUnlocked,
  isSoundEnabled,
  playChime,
  resetChime,
  setSoundEnabled,
  unlockChime,
} from '@/lib/notification-sound';

/**
 * The chime has two rules worth protecting: a muted user never hears it, and a
 * browser that has not had a gesture yet never produces one — because producing a
 * note on a suspended context is exactly the silent failure this code exists to
 * avoid.
 */

interface FakeAudioContext {
  state: AudioContextState;
  currentTime: number;
  destination: object;
  createGain: jest.Mock;
  createOscillator: jest.Mock;
  resume: jest.Mock;
}

function fakeContext(state: AudioContextState): FakeAudioContext {
  const gain = {
    gain: {
      setValueAtTime: jest.fn(),
      exponentialRampToValueAtTime: jest.fn(),
    },
    connect: jest.fn(),
  };
  const oscillator = {
    type: 'sine',
    frequency: { setValueAtTime: jest.fn() },
    connect: jest.fn(),
    start: jest.fn(),
    stop: jest.fn(),
  };

  // `resume()` resolves asynchronously in a real browser, so it must not flip the
  // state synchronously here either — the guard under test depends on that.
  const context: FakeAudioContext = {
    state,
    currentTime: 0,
    destination: {},
    createGain: jest.fn(() => ({ ...gain, gain: { ...gain.gain } })),
    createOscillator: jest.fn(() => ({ ...oscillator, frequency: { ...oscillator.frequency } })),
    resume: jest.fn(() => Promise.resolve()),
  };

  return context;
}

function installAudio(state: AudioContextState): FakeAudioContext {
  const context = fakeContext(state);
  (window as unknown as { AudioContext: unknown }).AudioContext = jest.fn(() => context);
  return context;
}

describe('notification chime', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetChime();
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    delete (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext;
  });

  it('defaults to enabled and persists the mute preference', () => {
    expect(isSoundEnabled()).toBe(true);

    setSoundEnabled(false);
    expect(window.localStorage.getItem(SOUND_PREFERENCE_KEY)).toBe('off');
    expect(isSoundEnabled()).toBe(false);

    setSoundEnabled(true);
    expect(isSoundEnabled()).toBe(true);
  });

  it('drops the chime before a gesture has unlocked audio', () => {
    installAudio('suspended');

    expect(isChimeUnlocked()).toBe(false);
    expect(playChime()).toBe(false);
  });

  it('never plays for a muted user, even after unlocking', () => {
    installAudio('running');
    unlockChime();
    expect(isChimeUnlocked()).toBe(true);

    setSoundEnabled(false);
    expect(playChime({ urgent: true })).toBe(false);

    setSoundEnabled(true);
    expect(playChime({ urgent: true })).toBe(true);
  });

  it('plays three notes for an actionable alert and two otherwise', () => {
    const context = installAudio('running');
    unlockChime();

    expect(playChime({ urgent: true })).toBe(true);
    expect(context.createOscillator).toHaveBeenCalledTimes(3);

    context.createOscillator.mockClear();
    expect(playChime({ urgent: false })).toBe(true);
    expect(context.createOscillator).toHaveBeenCalledTimes(2);
  });

  it('stays silent when the browser has no audio support', () => {
    expect(playChime()).toBe(false);
    expect(playChime({ force: true })).toBe(false);
  });
});
