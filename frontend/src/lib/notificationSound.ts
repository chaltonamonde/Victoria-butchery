/**
 * Soft, pleasant synthesized notification chime powered by Web Audio API.
 * - Complies with browser autoplay rules by unlocking audio after the first user interaction.
 * - Persists mute/unmute preference per user in localStorage.
 * - Never plays on page load unless explicitly triggered by a live arrival or user sound-on toggle.
 */

const SOUND_MUTE_STORAGE_PREFIX = 'vb_notif_sound_muted:';

type WebkitWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let listenersRegistered = false;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as WebkitWindow;
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function ensureAudioContext(): AudioContext | null {
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockNotificationAudio(): boolean {
  const ctx = ensureAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (ctx.state === 'running') {
          audioUnlocked = true;
        }
      });
    } else if (ctx.state === 'running') {
      audioUnlocked = true;
    }

    // Play an inaudible 1-sample buffer to satisfy iOS Safari / Chrome gesture unlock
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    audioUnlocked = true;
    return true;
  } catch {
    return false;
  }
}

export function registerAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || audioUnlocked || listenersRegistered) {
    return () => {};
  }

  listenersRegistered = true;
  const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart'];

  const handleFirstGesture = () => {
    unlockNotificationAudio();
    for (const evt of events) {
      window.removeEventListener(evt, handleFirstGesture, true);
    }
    listenersRegistered = false;
  };

  for (const evt of events) {
    window.addEventListener(evt, handleFirstGesture, { capture: true, passive: true });
  }

  return () => {
    for (const evt of events) {
      window.removeEventListener(evt, handleFirstGesture, true);
    }
    listenersRegistered = false;
  };
}

export function getNotificationSoundMuted(userKey: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(`${SOUND_MUTE_STORAGE_PREFIX}${userKey}`) === '1';
  } catch {
    return false;
  }
}

export function setNotificationSoundMuted(userKey: string, muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${SOUND_MUTE_STORAGE_PREFIX}${userKey}`, muted ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Plays a gentle two-note warm acoustic chime (~360ms, soft gain).
 * Safe no-op if audio has not been unlocked by a user gesture yet (unless fromUserGesture=true).
 */
export function playGentleNotificationChime(fromUserGesture = false): boolean {
  try {
    if (fromUserGesture) {
      unlockNotificationAudio();
    }
    if (!audioUnlocked && !fromUserGesture) {
      return false;
    }

    const ctx = ensureAudioContext();
    if (!ctx) return false;

    const triggerTone = () => {
      const now = ctx.currentTime + 0.01;

      // Soft warm two-tone chime: A5 (880 Hz) -> E6 (1318.5 Hz)
      const notes = [
        { freq: 880, start: now, duration: 0.22, peakGain: 0.055 },
        { freq: 1318.51, start: now + 0.11, duration: 0.30, peakGain: 0.068 },
      ];

      for (const note of notes) {
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const gain = ctx.createGain();
        const overtoneGain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.freq, note.start);

        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(note.freq * 2, note.start);

        gain.gain.setValueAtTime(0.0001, note.start);
        gain.gain.linearRampToValueAtTime(note.peakGain, note.start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, note.start + note.duration);

        overtoneGain.gain.setValueAtTime(0.0001, note.start);
        overtoneGain.gain.linearRampToValueAtTime(note.peakGain * 0.16, note.start + 0.015);
        overtoneGain.gain.exponentialRampToValueAtTime(0.0001, note.start + note.duration * 0.6);

        osc.connect(gain);
        overtone.connect(overtoneGain);
        overtoneGain.connect(gain);
        gain.connect(ctx.destination);

        osc.start(note.start);
        overtone.start(note.start);
        osc.stop(note.start + note.duration + 0.02);
        overtone.stop(note.start + note.duration + 0.02);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') {
            audioUnlocked = true;
            triggerTone();
          }
        })
        .catch(() => {
          // Browser blocked autoplay until user interacts; silently ignore
        });
      return false;
    }

    if (ctx.state === 'running') {
      triggerTone();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

