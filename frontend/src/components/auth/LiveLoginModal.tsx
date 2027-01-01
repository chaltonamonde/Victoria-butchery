import { ArrowLeft, KeyRound, Mail, Moon, Phone, Server, ShieldCheck, Smartphone, Sun } from 'lucide-react';
import { useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import { VICTORIA_BRAND } from '../brand/brandConstants';
import {
  BrandedAuthBackdrop,
  VictoriaCrest,
} from '../brand/VictoriaCrest';
import { ModalShell } from '../ui/MotionPrimitives';

function StaffLoginForm({
  onSuccess,
  onCancel,
  cancelLabel,
  submitLabel,
  bannerTitle,
  bannerBody,
  showCrestInBanner = true,
}: {
  onSuccess?: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
  submitLabel: string;
  bannerTitle: string;
  bannerBody: string;
  showCrestInBanner?: boolean;
}) {
  const {
    loginToLiveServer,
    pendingMfaChallenge,
    submitMfaCode,
    cancelMfaChallenge,
  } = useVictoriaStore();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const outcome = await loginToLiveServer(identifier, password);
      setPassword('');
      if (!outcome.mfaRequired) {
        onSuccess?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to live API.');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await submitMfaCode(mfaCode);
      setMfaCode('');
      setUseRecovery(false);
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify code.');
    } finally {
      setLoading(false);
    }
  };

  if (pendingMfaChallenge) {
    const isEnroll = pendingMfaChallenge.mfaMode === 'ENROLL';
    return (
      <div className="space-y-4">
        <div
          className="flex items-start gap-3 p-3.5 rounded-2xl border"
          style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}
        >
          <Smartphone className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--vb-accent-strong)' }} />
          <div className="text-xs space-y-0.5">
            <p className="font-bold" style={{ color: 'var(--vb-accent-strong)' }}>
              {isEnroll ? 'Set Up 2-Step Login (One-Time Setup)' : 'Step 2: Enter Security Code'}
            </p>
            <p style={{ color: 'var(--vb-text-muted)' }}>
              {isEnroll
                ? `Welcome ${pendingMfaChallenge.userHint.name}. Protect your account with Google Authenticator or Microsoft Authenticator on your phone.`
                : `Signing in as ${pendingMfaChallenge.userHint.name}. Open your Authenticator app to get your 6-digit code.`}
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl border text-xs font-medium"
            style={{
              backgroundColor: 'var(--vb-danger-soft)',
              borderColor: 'rgba(196, 22, 36, 0.35)',
              color: 'var(--vb-danger)',
            }}
          >
            {error}
          </div>
        )}

        {isEnroll && (
          <div
            className="rounded-2xl border p-3.5 space-y-3 text-xs"
            style={{ backgroundColor: 'var(--vb-surface)', borderColor: 'var(--vb-line)' }}
          >
            <ol className="list-decimal pl-4 space-y-1" style={{ color: 'var(--vb-text-muted)' }}>
              <li>Install <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> on your phone.</li>
              <li>Tap <strong>+</strong> and scan the square code below (or type the backup key).</li>
              <li>Type the 6-digit code shown on your phone below to finish.</li>
            </ol>

            {pendingMfaChallenge.qrCodeDataUrl && (
              <div className="flex justify-center py-1">
                <img
                  src={pendingMfaChallenge.qrCodeDataUrl}
                  alt="Authenticator setup QR code"
                  className="w-44 h-44 rounded-xl border bg-white p-2"
                />
              </div>
            )}

            {pendingMfaChallenge.manualKey && (
              <div className="text-center">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--vb-text-soft)' }}>
                  Manual Setup Key
                </p>
                <p className="font-mono text-xs font-bold tracking-wider mt-0.5 select-all">
                  {pendingMfaChallenge.manualKey}
                </p>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleMfaSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold mb-1.5">
              {useRecovery ? 'Backup Recovery Code (e.g. ABCD-EFGH)' : '6-Digit Code From Your Phone'}
            </label>
            <input
              type="text"
              required
              autoFocus
              autoComplete="one-time-code"
              inputMode={useRecovery ? 'text' : 'numeric'}
              value={mfaCode}
              onChange={(e) =>
                setMfaCode(
                  useRecovery
                    ? e.target.value.toUpperCase().slice(0, 12)
                    : e.target.value.replace(/\D/g, '').slice(0, 6)
                )
              }
              placeholder={useRecovery ? 'XXXX-XXXX' : '123456'}
              className="w-full px-3.5 py-2.5 text-center text-base font-mono tracking-[0.25em] vb-input"
            />
          </div>

          {!isEnroll && (
            <button
              type="button"
              onClick={() => {
                setUseRecovery((prev) => !prev);
                setMfaCode('');
                setError(null);
              }}
              className="text-[11px] font-semibold underline cursor-pointer"
              style={{ color: 'var(--vb-accent-strong)' }}
            >
              {useRecovery
                ? 'Back to 6-digit Authenticator app code'
                : 'Lost your phone? Use a single-use backup recovery code'}
            </button>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                cancelMfaChallenge();
                setMfaCode('');
                setUseRecovery(false);
                setError(null);
              }}
              className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {loading ? 'Checking...' : isEnroll ? 'Save & Sign In' : 'Verify & Sign In'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div
        className="flex items-center gap-3 p-3.5 rounded-2xl border"
        style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}
      >
        {showCrestInBanner && <VictoriaCrest size={38} className="shrink-0" />}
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
            borderColor: 'rgba(196, 22, 36, 0.35)',
            color: 'var(--vb-danger)',
          }}
        >
          {error}
        </div>
      )}

      <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs font-semibold mb-1.5">Username or Work Email</label>
          <input
            type="text"
            required
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="e.g. finance.brian or name@victoriabutchery.co.ke"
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
            placeholder="Enter your personal password"
            className="w-full px-3.5 py-2.5 text-sm vb-input"
          />
        </div>

        <p className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
          Forgot your password? Contact your Administrator to reset it.
        </p>

        <div className="flex justify-end gap-2 pt-1">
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
    </div>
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
      title={`${VICTORIA_BRAND.legalName} — Sign In`}
      subtitle="Sign in with your login username or work email and password to access your account."
      maxWidthClass="max-w-md"
    >
      <StaffLoginForm
        onSuccess={onClose}
        onCancel={onClose}
        cancelLabel="Cancel"
        submitLabel="Sign In"
        bannerTitle="Staff Portal"
        bannerBody="Each account is strictly locked to its own role permissions and records."
        showCrestInBanner
      />
    </ModalShell>
  );
}

export function StaffLoginGate() {
  const { theme, toggleTheme } = useVictoriaStore();

  return (
    <BrandedAuthBackdrop>
      <button
        type="button"
        onClick={toggleTheme}
        aria-label="Toggle color theme"
        className="fixed top-5 right-5 z-20 w-10 h-10 vb-icon-circle inline-flex items-center justify-center cursor-pointer shadow-md"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      <div
        className="vb-shell-frame w-full max-w-[460px] rounded-[24px] p-5 sm:p-7 space-y-4 backdrop-blur-xs"
        style={{ backgroundColor: 'var(--vb-bg)' }}
      >
        {/* Official Brand Crest Showcase Header */}
        <VictoriaCrest variant="banner" />

        <div className="text-center space-y-1">
          <p
            className="text-[11px] font-bold uppercase tracking-[0.18em]"
            style={{ color: 'var(--vb-accent-strong)' }}
          >
            Nakuru Main Plant · Private Staff Portal
          </p>
        </div>

        <StaffLoginForm
          submitLabel="Sign In"
          bannerTitle="Strict Account Access"
          bannerBody="Enter your login username or work email and password to access only your assigned workspace."
          showCrestInBanner={false}
        />

        <div
          className="pt-3 border-t text-[11px] space-y-1.5"
          style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}
        >
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <Mail className="w-3 h-3" style={{ color: 'var(--vb-accent-strong)' }} />
              {VICTORIA_BRAND.email}
            </span>
            <span className="inline-flex items-center gap-1">
              <Phone className="w-3 h-3" style={{ color: 'var(--vb-accent-strong)' }} />
              {VICTORIA_BRAND.phones}
            </span>
          </div>
          <div className="flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--vb-accent-strong)' }} />
            <span>Kenya Cold-Chain ERP · KES · Africa/Nairobi (EAT)</span>
          </div>
        </div>
      </div>
    </BrandedAuthBackdrop>
  );
}
