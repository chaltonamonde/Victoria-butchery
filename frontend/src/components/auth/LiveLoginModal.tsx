import { KeyRound, Moon, Server, ShieldCheck, Sun } from 'lucide-react';
import { useState } from 'react';
import { victoriaApi } from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import { VictoriaCrest } from '../brand/VictoriaCrest';
import { ModalShell } from '../ui/MotionPrimitives';

function StaffLoginForm({
  onSuccess,
  onCancel,
  cancelLabel,
  submitLabel,
  bannerTitle,
  bannerBody,
}: {
  onSuccess?: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
  submitLabel: string;
  bannerTitle: string;
  bannerBody: string;
}) {
  const { loginToLiveServer } = useVictoriaStore();
  const [email, setEmail] = useState('');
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
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to live API.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div
        className="flex items-center gap-3 p-3.5 rounded-2xl border"
        style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}
      >
        <VictoriaCrest size={38} className="shrink-0" />
        <div className="text-xs">
          <p className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--vb-accent-strong)' }}>
            <Server className="w-3.5 h-3.5" strokeWidth={1.75} />
            {bannerTitle}
          </p>
          <p className="mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
            {bannerBody}
          </p>
        </div>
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
        <label className="block text-xs font-semibold mb-1.5">Work Email</label>
        <input
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@victoriabutchery.co.ke"
          className="w-full px-3.5 py-2.5 text-sm vb-input"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1.5">Password</label>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter staff password"
          className="w-full px-3.5 py-2.5 text-sm vb-input"
        />
      </div>

      <p className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
        API Endpoint: <span className="font-mono">{victoriaApi.baseUrl}</span> · Server-side RBAC enforced.
      </p>

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
          >
            {cancelLabel ?? 'Cancel'}
          </button>
        )}
        <button
          type="submit"
          disabled={loading}
          className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5" strokeWidth={1.75} />
          {loading ? 'Signing In...' : submitLabel}
        </button>
      </div>
    </form>
  );
}

export function LiveLoginModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Staff Login — Connect Live PostgreSQL API"
      subtitle={`Authenticates against ${victoriaApi.baseUrl} with httpOnly session cookies & server RBAC.`}
      maxWidthClass="max-w-md"
    >
      <StaffLoginForm
        onSuccess={onClose}
        onCancel={onClose}
        cancelLabel="Stay in Demo Mode"
        submitLabel="Sign In to Live DB"
        bannerTitle="Live Backend Mode"
        bannerBody="Switches off the client demo role switcher and enforces server-side RBAC."
      />
    </ModalShell>
  );
}

export function StaffLoginGate() {
  const { theme, toggleTheme } = useVictoriaStore();

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center px-4 py-10 relative"
      style={{ backgroundColor: 'var(--vb-backdrop)', color: 'var(--vb-text)' }}
    >
      <button
        type="button"
        onClick={toggleTheme}
        aria-label="Toggle color theme"
        className="absolute top-5 right-5 w-10 h-10 vb-icon-circle inline-flex items-center justify-center cursor-pointer"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      <div
        className="vb-shell-frame w-full max-w-md rounded-[24px] p-6 sm:p-8 space-y-5"
        style={{ backgroundColor: 'var(--vb-bg)' }}
      >
        <div className="text-center space-y-1.5">
          <div className="flex justify-center mb-2">
            <VictoriaCrest size={52} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">VICTORIA BUTCHERY</h1>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: 'var(--vb-accent-strong)' }}>
            Nakuru Central Cold Hub · Staff Portal
          </p>
        </div>

        <StaffLoginForm
          submitLabel="Sign In to Victoria Butchery"
          bannerTitle="Protected Production Access"
          bannerBody="Authorized staff credentials required. All orders, credit overrides, and payouts are audited."
        />

        <div
          className="flex items-center justify-center gap-1.5 text-[11px] pt-1"
          style={{ color: 'var(--vb-text-soft)' }}
        >
          <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--vb-accent-strong)' }} />
          <span>Kenya Operations · KES · Africa/Nairobi (EAT)</span>
        </div>
      </div>
    </div>
  );
}
