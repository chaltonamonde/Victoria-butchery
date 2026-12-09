import { KeyRound, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import { ModalShell } from '../ui/MotionPrimitives';

interface QuickPinModalProps {
  open: boolean;
  onClose: () => void;
}

export function QuickPinModal({ open, onClose }: QuickPinModalProps) {
  const { updateOwnPin, deviceTrustMeta, liveUser } = useVictoriaStore();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const hasPin = Boolean(deviceTrustMeta?.hasPin || liveUser?.hasPin);

  const resetForm = () => {
    setCurrentPassword('');
    setNewPin('');
    setConfirmPin('');
    setError(null);
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!currentPassword) {
      setError('Confirm your current account password first.');
      return;
    }
    if (!/^\d{4,6}$/.test(newPin)) {
      setError('Quick PIN must be 4 to 6 numeric digits (e.g. 4829).');
      return;
    }
    if (newPin !== confirmPin) {
      setError('PIN confirmation does not match.');
      return;
    }
    setBusy(true);
    try {
      await updateOwnPin(currentPassword, newPin);
      resetForm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Quick PIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearPin = async () => {
    setError(null);
    if (!currentPassword) {
      setError('Enter your current password before clearing your Quick PIN.');
      return;
    }
    setBusy(true);
    try {
      await updateOwnPin(currentPassword, null);
      resetForm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear Quick PIN.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={hasPin ? 'Update Quick Switch PIN' : 'Set Quick Switch PIN'}
      subtitle="Verify your password to enable 4-6 digit PIN unlock and quick switching on trusted terminals."
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSavePin} className="space-y-4">
        {error && (
          <div
            className="p-3 rounded-2xl border text-xs"
            style={{
              backgroundColor: 'var(--vb-danger-soft)',
              borderColor: 'var(--vb-danger)',
              color: 'var(--vb-danger)',
            }}
          >
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold mb-1.5">Current Account Password</label>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Confirm your current password"
            className="w-full px-3.5 py-2.5 text-sm vb-input"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">New PIN (4-6 digits)</label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="e.g. 4829"
              className="w-full px-3.5 py-2.5 text-sm vb-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Confirm PIN</label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Re-enter PIN"
              className="w-full px-3.5 py-2.5 text-sm vb-input"
            />
          </div>
        </div>

        <div
          className="rounded-xl border px-3 py-2.5 text-[11px]"
          style={{
            backgroundColor: 'var(--vb-surface)',
            borderColor: 'var(--vb-line)',
            color: 'var(--vb-text-muted)',
          }}
        >
          <p className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--vb-text)' }}>
            <KeyRound className="w-3.5 h-3.5" />
            Security policy
          </p>
          <p className="mt-0.5">
            Quick PIN works only on browsers where you have signed in with your password. Your password is still required at the start of each day or after 5 wrong PIN attempts.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          {hasPin ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleClearPin()}
              className="px-3.5 py-2 text-xs rounded-full border font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              style={{
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
                backgroundColor: 'var(--vb-danger-soft)',
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove PIN
            </button>
          ) : (
            <span />
          )}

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
              disabled={busy}
              className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {busy ? 'Saving...' : 'Save Quick PIN'}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}

