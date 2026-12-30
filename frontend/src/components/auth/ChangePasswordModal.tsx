import { KeyRound, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import { ModalShell } from '../ui/MotionPrimitives';
import { QuickPinModal } from './QuickPinModal';

export function ChangePasswordModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { liveUser, deviceTrustMeta, changeOwnPassword } = useVictoriaStore();
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    setLoading(true);
    try {
      await changeOwnPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <ModalShell
      open={open}
      onClose={onClose}
      title="Change Account Password"
      subtitle={`Signed in as ${liveUser?.email ?? 'staff user'} · hashed with bcrypt.`}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          className="flex items-center gap-2.5 p-3 rounded-xl border text-xs"
          style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--vb-accent-strong)' }} />
          <span style={{ color: 'var(--vb-text-muted)' }}>
            Use at least 10 characters with an uppercase letter, lowercase letter, number, and symbol (like !@#).
          </span>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl border text-xs font-medium"
            style={{
              backgroundColor: 'var(--vb-danger-soft)',
              borderColor: 'rgba(185, 43, 59, 0.35)',
              color: 'var(--vb-danger)',
            }}
          >
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold mb-1.5">Current Password</label>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm vb-input"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1.5">New Password (min 10 chars)</label>
          <input
            type="password"
            required
            minLength={10}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm vb-input"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1.5">Confirm New Password</label>
          <input
            type="password"
            required
            minLength={10}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm vb-input"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <button
            type="button"
            onClick={() => setPinModalOpen(true)}
            className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
            {deviceTrustMeta?.hasPin || liveUser?.hasPin ? 'Manage Quick PIN' : 'Set Quick PIN'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" strokeWidth={1.75} />
              {loading ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
    <QuickPinModal open={pinModalOpen} onClose={() => setPinModalOpen(false)} />
    </>
  );
}
