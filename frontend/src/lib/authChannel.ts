const AUTH_CHANNEL_NAME = 'vb_auth_sync';
const AUTH_STORAGE_KEY = 'vb_auth_sync_event';

export type AuthSyncEvent =
  | { type: 'LOGIN'; userId: string; userName: string; ts: number }
  | { type: 'LOGOUT'; ts: number }
  | { type: 'SWITCH_START'; ts: number }
  | { type: 'LOCKED'; reason: 'manual' | 'idle'; ts: number }
  | { type: 'UNLOCKED'; userId: string; ts: number }
  | { type: 'ACTIVITY'; ts: number };

type WireAuthEvent = AuthSyncEvent & { senderId: string };

const TAB_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;

let sharedChannel: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    sharedChannel = new BroadcastChannel(AUTH_CHANNEL_NAME);
  }
  return sharedChannel;
}

export function broadcastAuthEvent(
  event:
    | { type: 'LOGIN'; userId: string; userName: string }
    | { type: 'LOGOUT' }
    | { type: 'SWITCH_START' }
    | { type: 'LOCKED'; reason: 'manual' | 'idle' }
    | { type: 'UNLOCKED'; userId: string }
    | { type: 'ACTIVITY' }
): void {
  const payload: WireAuthEvent = {
    ...event,
    senderId: TAB_ID,
    ts: Date.now(),
  } as WireAuthEvent;

  try {
    getBroadcastChannel()?.postMessage(payload);
  } catch {
    // Ignore closed/unsupported channel errors and rely on storage event fallback
  }

  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function subscribeAuthEvents(handler: (event: AuthSyncEvent) => void): () => void {
  let lastSeenTs = 0;

  const deliver = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as Partial<WireAuthEvent>;
    if (!msg.type || msg.senderId === TAB_ID) return;
    const ts = typeof msg.ts === 'number' ? msg.ts : Date.now();
    // Deduplicate when both BroadcastChannel and storage fallback fire for the same broadcast
    if (ts <= lastSeenTs && msg.type !== 'ACTIVITY') return;
    lastSeenTs = ts;
    handler(msg as AuthSyncEvent);
  };

  let channel: BroadcastChannel | null = null;
  const onChannelMessage = (e: MessageEvent) => deliver(e.data);
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    channel.addEventListener('message', onChannelMessage);
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key !== AUTH_STORAGE_KEY || !e.newValue) return;
    try {
      deliver(JSON.parse(e.newValue));
    } catch {
      // Ignore malformed storage payload
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    if (channel) {
      channel.removeEventListener('message', onChannelMessage);
      channel.close();
    }
    window.removeEventListener('storage', onStorage);
  };
}

