import type { NotificationSeverity } from '../types/domain';

/**
 * Multi-tone synthesized notification audio powered by Web Audio API.
 * - Distinct pleasant tones per severity: INFO (soft pop), SUCCESS (warm triad),
 *   ACTION_REQUIRED (two-note chime), WARNING/CRITICAL (crisp double-pulse alert).
 * - Complies with browser autoplay rules by unlocking audio after first user gesture.
 * - Persists mute/unmute preference per user in localStorage.
 * - Never plays on page load unless explicitly triggered by a live arrival or user toggle.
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

interface ToneNote {
  freq: number;
  offset: number;
  duration: number;
  peakGain: number;
  wave?: OscillatorType;
}

function getNotesForSeverity(severity: NotificationSeverity): ToneNote[] {
  switch (severity) {
    case 'CRITICAL':
      // Crisp, clear urgent alert pulse (distinct from routine chimes, never harsh)
      return [
        { freq: 783.99, offset: 0, duration: 0.14, peakGain: 0.085, wave: 'triangle' },
        { freq: 1046.5, offset: 0.12, duration: 0.16, peakGain: 0.095, wave: 'triangle' },
        { freq: 783.99, offset: 0.28, duration: 0.14, peakGain: 0.085, wave: 'triangle' },
        { freq: 1046.5, offset: 0.40, duration: 0.24, peakGain: 0.095, wave: 'sine' },
      ];
    case 'WARNING':
      // Gentle two-note descending attention chime
      return [
        { freq: 987.77, offset: 0, duration: 0.18, peakGain: 0.068, wave: 'sine' },
        { freq: 783.99, offset: 0.14, duration: 0.26, peakGain: 0.072, wave: 'sine' },
      ];
    case 'SUCCESS':
      // Soft ascending confirmation triad
      return [
        { freq: 880, offset: 0, duration: 0.14, peakGain: 0.048, wave: 'sine' },
        { freq: 1108.73, offset: 0.09, duration: 0.16, peakGain: 0.052, wave: 'sine' },
        { freq: 1318.51, offset: 0.18, duration: 0.24, peakGain: 0.058, wave: 'sine' },
      ];
    case 'INFO':
      // Subtle single soft marimba pop
      return [{ freq: 783.99, offset: 0, duration: 0.17, peakGain: 0.045, wave: 'sine' }];
    case 'ACTION_REQUIRED':
    default:
      // Warm two-note acoustic chime: A5 -> E6
      return [
        { freq: 880, offset: 0, duration: 0.22, peakGain: 0.058, wave: 'sine' },
        { freq: 1318.51, offset: 0.11, duration: 0.30, peakGain: 0.072, wave: 'sine' },
      ];
  }
}

/**
 * Plays a severity-aware pleasant synthesized tone.
 * Safe no-op if audio has not been unlocked by a user gesture yet (unless fromUserGesture=true).
 */
export function playNotificationTone(
  severity: NotificationSeverity = 'ACTION_REQUIRED',
  fromUserGesture = false
): boolean {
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
      const notes = getNotesForSeverity(severity);

      for (const note of notes) {
        const start = now + note.offset;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const gain = ctx.createGain();
        const overtoneGain = ctx.createGain();

        osc.type = note.wave ?? 'sine';
        osc.frequency.setValueAtTime(note.freq, start);

        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(note.freq * 2, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(note.peakGain, start + 0.016);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);

        overtoneGain.gain.setValueAtTime(0.0001, start);
        overtoneGain.gain.linearRampToValueAtTime(note.peakGain * 0.16, start + 0.014);
        overtoneGain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration * 0.6);

        osc.connect(gain);
        overtone.connect(overtoneGain);
        overtoneGain.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        overtone.start(start);
        osc.stop(start + note.duration + 0.02);
        overtone.stop(start + note.duration + 0.02);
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

export function playGentleNotificationChime(fromUserGesture = false): boolean {
  return playNotificationTone('ACTION_REQUIRED', fromUserGesture);
}
