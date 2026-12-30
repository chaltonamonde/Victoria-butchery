import { KeyRound, LogOut, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import { VICTORIA_BRAND } from '../brand/brandConstants';
import { BrandedAuthBackdrop, VictoriaCrest } from '../brand/VictoriaCrest';

export function ForcePasswordGate() {
  const { liveUser, roleMeta, changeOwnPassword, logoutToDemo } = useVictoriaStore();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (
      newPassword.length < 10 ||
      !/[A-Z]/.test(newPassword) ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword) ||
      !/[^A-Za-z0-9]/.test(newPassword)
    ) {
      setError('Password must be at least 10 characters with an uppercase letter, lowercase letter, number, and symbol (like !@#).');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await changeOwnPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BrandedAuthBackdrop>
      <div className="w-full max-w-md vb-shell-frame rounded-3xl p-6 sm:p-8 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <VictoriaCrest size={42} />
            <div className="min-w-0">
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.16em]"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                Password Setup Required
              </p>
              <h1 className="text-base font-bold truncate">{VICTORIA_BRAND.legalName}</h1>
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
            <ShieldAlert className="w-4 h-4" strokeWidth={2} />
          </span>
        </div>

        <div
          className="rounded-2xl border p-3.5 text-xs space-y-1"
          style={{
            backgroundColor: 'var(--vb-warning-soft)',
            borderColor: 'var(--vb-line-gold)',
            color: 'var(--vb-warning)',
          }}
        >
          <p className="font-bold">
            Welcome, {liveUser?.name} ({roleMeta.label})
          </p>
          <p>
            You signed in with the initial onboarding password. Set your own private password before opening your account workspace.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl border text-xs font-medium"
            style={{
              backgroundColor: 'var(--vb-danger-soft)',
              borderColor: 'var(--vb-danger)',
              color: 'var(--vb-danger)',
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold mb-1.5">Current Temporary Password</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current onboarding password"
              className="w-full px-3.5 py-2.5 text-sm vb-input"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">
              New Personal Password (min 10 chars, upper/lower/number/symbol)
            </label>
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Choose a unique personal password"
              className="w-full px-3.5 py-2.5 text-sm vb-input"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">Confirm New Password</label>
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your new password"
              className="w-full px-3.5 py-2.5 text-sm vb-input"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => void logoutToDemo()}
              className="px-4 py-2.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {busy ? 'Saving...' : 'Save Password & Enter'}
            </button>
          </div>
        </form>
      </div>
    </BrandedAuthBackdrop>
  );
}

