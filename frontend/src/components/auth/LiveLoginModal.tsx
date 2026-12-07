import { KeyRound, Server } from 'lucide-react';
import { useState } from 'react';
import { victoriaApi } from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import { VictoriaCrest } from '../brand/VictoriaCrest';
import { ModalShell } from '../ui/MotionPrimitives';

export function LiveLoginModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { loginToLiveServer } = useVictoriaStore();
  const [email, setEmail] = useState('samuel.kiprop@victoriabutchery.co.ke');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await loginToLiveServer(email, password);
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to live API.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Staff Login — Connect Live PostgreSQL API"
      subtitle={`Authenticates against ${victoriaApi.baseUrl} with httpOnly session cookies & server RBAC.`}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center gap-3 p-3 rounded-xl border" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}>
          <VictoriaCrest size={38} />
          <div className="text-xs">
            <p className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--vb-gold)' }}>
              <Server className="w-3.5 h-3.5" />
              Live Backend Mode
            </p>
            <p style={{ color: 'var(--vb-text-muted)' }}>
              Switches off the client demo role switcher and enforces server-side RBAC.
            </p>
          </div>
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
          <label className="block text-xs font-semibold mb-1">Work Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Password</label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter staff password"
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
        </div>

        <p className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
          Requires running backend + PostgreSQL (`cd backend && npm run dev`). Seeded role emails are listed in `README.md`.
        </p>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
            style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
          >
            Stay in Demo Mode
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
          >
            <KeyRound className="w-3.5 h-3.5" />
            {loading ? 'Signing In...' : 'Sign In to Live DB'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

