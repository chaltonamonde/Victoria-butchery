import { KeyRound, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import { ModalShell } from '../ui/MotionPrimitives';

export function ChangePasswordModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { liveUser, changeOwnPassword } = useVictoriaStore();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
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
          <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--vb-gold)' }} />
          <span style={{ color: 'var(--vb-text-muted)' }}>
            Use at least 8 characters including letters, numbers, or symbols.
          </span>
        </div>

        {error && (
          <div
            className="p-3 rounded-xl border text-xs"
            style={{
              backgroundColor: 'var(--vb-danger-soft)',
              borderColor: 'rgba(228,93,106,0.45)',
              color: 'var(--vb-danger)',
            }}
          >
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold mb-1">Current Password</label>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">New Password (min 8 chars)</label>
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Confirm New Password</label>
          <input
            type="password"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
            style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
          >
            <KeyRound className="w-3.5 h-3.5" />
            {loading ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

