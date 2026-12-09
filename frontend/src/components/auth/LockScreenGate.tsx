import { AlertTriangle, KeyRound, Lock, LogOut, ShieldCheck, Unlock, Users } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import { VictoriaCrest } from '../brand/VictoriaCrest';

export function LockScreenGate() {
  const {
    liveUser,
    roleMeta,
    authSession,
    deviceTrustMeta,
    unlockScreen,
    initiateSwitchUser,
    logoutToDemo,
  } = useVictoriaStore();

  const canUsePin = Boolean(deviceTrustMeta?.canUsePinNow);
  const [preferPassword, setPreferPassword] = useState(false);
  const mode: 'pin' | 'password' = canUsePin && !preferPassword ? 'pin' : 'password';
  const [credential, setCredential] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lockBannerReason =
    authSession?.lockedReason === 'idle'
      ? 'Locked automatically after 5 minutes of inactivity.'
      : 'Manually locked to protect active butchery operations.';

  const pinNotice = (() => {
    if (!deviceTrustMeta) return null;
    if (deviceTrustMeta.pinBlockedUntilPassword) {
      return 'Quick PIN was disabled after 5 failed attempts. Enter your password to unlock and re-enable PIN access.';
    }
    if (deviceTrustMeta.requiresPasswordToday) {
      return 'First sign-in today: enter your account password to unlock and activate Quick PIN for today.';
    }
    if (!deviceTrustMeta.deviceTrusted) {
      return 'Quick PIN is not yet verified on this browser. Unlock with your password.';
    }
    if (!deviceTrustMeta.hasPin) {
      return 'No Quick PIN is configured for your account yet. Unlock with your password.';
    }
    return null;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!credential.trim()) {
      setError(mode === 'pin' ? 'Enter your 4 to 6 digit Quick PIN.' : 'Enter your password.');
      return;
    }
    setBusy(true);
    try {
      await unlockScreen(mode, credential);
      setCredential('');
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'PIN_LOCKED_REQUIRE_PASSWORD' ||
          err.code === 'DAILY_PASSWORD_REQUIRED' ||
          err.code === 'PIN_NOT_AVAILABLE')
      ) {
        setPreferPassword(true);
        setCredential('');
      }
      setError(err instanceof Error ? err.message : 'Unable to unlock session.');
    } finally {
      setBusy(false);
    }
  };

  const initials = (liveUser?.name ?? roleMeta.userName)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center px-4 py-8"
      style={{ backgroundColor: 'var(--vb-backdrop)', color: 'var(--vb-text)' }}
    >
      <div className="w-full max-w-md vb-shell-frame rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <VictoriaCrest size={42} />
            <div className="min-w-0">
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.16em]"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                Session Locked
              </p>
              <h1 className="font-display text-xl font-bold truncate">Victoria Butchery</h1>
            </div>
          </div>
          <span
            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 border"
            style={{
              backgroundColor: 'var(--vb-warning-soft)',
              borderColor: 'var(--vb-line-gold)',
              color: 'var(--vb-warning)',
            }}
          >
            <Lock className="w-4 h-4" strokeWidth={2} />
          </span>
        </div>

        <div
          className="rounded-2xl border p-4 flex items-center gap-3"
          style={{ backgroundColor: 'var(--vb-surface)', borderColor: 'var(--vb-line)' }}
        >
          <span
            className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0"
            style={{ backgroundColor: 'var(--vb-accent-strong)' }}
          >
            {initials || 'VB'}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold truncate">{liveUser?.name ?? roleMeta.userName}</p>
            <p className="text-xs truncate" style={{ color: 'var(--vb-text-muted)' }}>
              {roleMeta.label} · {liveUser?.branch.name ?? roleMeta.branchName}
            </p>
            <p className="text-[11px] mt-1" style={{ color: 'var(--vb-text-soft)' }}>
              {lockBannerReason}
            </p>
          </div>
        </div>

        {pinNotice && mode === 'password' && (
          <div
            className="rounded-2xl border p-3.5 text-xs flex items-start gap-2.5"
            style={{
              backgroundColor: 'var(--vb-warning-soft)',
              borderColor: 'var(--vb-line-gold)',
              color: 'var(--vb-warning)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{pinNotice}</span>
          </div>
        )}

        {error && (
          <div
            className="rounded-2xl border p-3.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--vb-danger-soft)',
              borderColor: 'var(--vb-danger)',
              color: 'var(--vb-danger)',
            }}
          >
            {error}
          </div>
        )}

        {canUsePin && (
          <div
            className="grid grid-cols-2 p-1 rounded-full border gap-1"
            style={{ backgroundColor: 'var(--vb-surface)', borderColor: 'var(--vb-line)' }}
          >
            <button
              type="button"
              onClick={() => {
                setPreferPassword(false);
                setCredential('');
                setError(null);
              }}
              className="py-2 rounded-full text-xs font-semibold transition cursor-pointer"
              style={
                mode === 'pin'
                  ? { backgroundColor: 'var(--vb-accent)', color: '#FFFFFF' }
                  : { color: 'var(--vb-text-muted)' }
              }
            >
              Quick PIN
            </button>
            <button
              type="button"
              onClick={() => {
                setPreferPassword(true);
                setCredential('');
                setError(null);
              }}
              className="py-2 rounded-full text-xs font-semibold transition cursor-pointer"
              style={
                mode === 'password'
                  ? { backgroundColor: 'var(--vb-accent)', color: '#FFFFFF' }
                  : { color: 'var(--vb-text-muted)' }
              }
            >
              Account Password
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold">
                {mode === 'pin' ? 'Quick PIN (4-6 digits)' : 'Account Password'}
              </label>
              {mode === 'pin' &&
                deviceTrustMeta &&
                deviceTrustMeta.pinFailedAttempts > 0 &&
                !deviceTrustMeta.pinBlockedUntilPassword && (
                  <span className="text-[11px] font-semibold" style={{ color: 'var(--vb-warning)' }}>
                    {deviceTrustMeta.pinAttemptsRemaining} attempts left before password required
                  </span>
                )}
            </div>
            <input
              type="password"
              autoFocus
              required
              inputMode={mode === 'pin' ? 'numeric' : 'text'}
              maxLength={mode === 'pin' ? 6 : 128}
              pattern={mode === 'pin' ? '\\d{4,6}' : undefined}
              value={credential}
              onChange={(e) =>
                setCredential(
                  mode === 'pin' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value
                )
              }
              placeholder={mode === 'pin' ? 'Enter 4-6 digit PIN' : 'Enter password to unlock'}
              className="w-full px-4 py-3 text-sm vb-input tracking-wider"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 text-xs vb-btn-primary inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {mode === 'pin' ? (
              <ShieldCheck className="w-4 h-4" strokeWidth={1.75} />
            ) : (
              <KeyRound className="w-4 h-4" strokeWidth={1.75} />
            )}
            <Unlock className="w-4 h-4" strokeWidth={1.75} />
            {busy ? 'Unlocking...' : mode === 'pin' ? 'Unlock with Quick PIN' : 'Unlock with Password'}
          </button>
        </form>

        <div
          className="pt-3 border-t flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--vb-line)' }}
        >
          <button
            type="button"
            onClick={() => void initiateSwitchUser()}
            className="flex-1 py-2.5 px-3 text-xs vb-btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" strokeWidth={1.75} />
            Switch user
          </button>
          <button
            type="button"
            onClick={() => void logoutToDemo()}
            className="flex-1 py-2.5 px-3 text-xs vb-btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
            Logout
          </button>
        </div>
      </div>
    </div>
  );
}
