import { AlertTriangle, ArrowLeft, KeyRound, Moon, Server, ShieldCheck, Sun, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, mapServerRole, type TrustedDeviceProfile } from '../../api/victoriaApi';
import { ROLE_DEFINITIONS } from '../../data/seedData';
import { useVictoriaStore } from '../../store/storeContext';
import { VictoriaCrest } from '../brand/VictoriaCrest';
import { ModalShell } from '../ui/MotionPrimitives';

function profileInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function getProfileBadgeText(profile: TrustedDeviceProfile): string {
  if (profile.pinBlockedUntilPassword) return 'PIN locked · use password';
  if (profile.requiresPasswordToday) return 'Password needed today';
  if (!profile.hasPin) return 'No Quick PIN yet';
  if (profile.canUsePinNow) return 'Quick PIN ready';
  return 'Password sign-in';
}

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
  const { loginToLiveServer, pinSwitchUser, trustedProfiles, refreshDeviceProfiles } =
    useVictoriaStore();
  const [selectedPinProfile, setSelectedPinProfile] = useState<TrustedDeviceProfile | null>(null);
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  useEffect(() => {
    void refreshDeviceProfiles();
  }, [refreshDeviceProfiles]);

  const trustedDeviceCards = trustedProfiles.filter((p) => p.deviceTrusted);

  const handleProfileClick = (profile: TrustedDeviceProfile) => {
    setError(null);
    setPin('');
    if (profile.canUsePinNow) {
      setInfoNotice(null);
      setSelectedPinProfile(profile);
      return;
    }
    setSelectedPinProfile(null);
    if (profile.pinBlockedUntilPassword) {
      setInfoNotice(
        `${profile.name}'s Quick PIN was disabled after 5 failed attempts. Sign in below with email & password to re-enable it.`
      );
    } else if (profile.requiresPasswordToday) {
      setInfoNotice(
        `Start of a new day: sign in once with ${profile.name}'s email & password below to verify this terminal and enable Quick PIN today.`
      );
    } else {
      setInfoNotice(
        `${profile.name} has no Quick PIN set yet. Sign in with email & password below, then configure a Quick PIN under Password.`
      );
    }
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPinProfile) return;
    setError(null);
    if (!/^\d{4,6}$/.test(pin)) {
      setError('Enter your 4 to 6 digit Quick PIN.');
      return;
    }
    setLoading(true);
    try {
      await pinSwitchUser(selectedPinProfile.id, pin);
      setPin('');
      setSelectedPinProfile(null);
      onSuccess?.();
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'PIN_LOCKED_REQUIRE_PASSWORD' ||
          err.code === 'DAILY_PASSWORD_REQUIRED' ||
          err.code === 'PIN_NOT_AVAILABLE')
      ) {
        setInfoNotice(err.message);
        setSelectedPinProfile(null);
        setPin('');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to switch user with PIN.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await loginToLiveServer(email, password);
      setPassword('');
      setInfoNotice(null);
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to live API.');
    } finally {
      setLoading(false);
    }
  };

  if (selectedPinProfile) {
    const roleLabel = ROLE_DEFINITIONS[mapServerRole(selectedPinProfile.role)].label;
    return (
      <form onSubmit={handlePinSubmit} className="space-y-4">
        <div
          className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border"
          style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
              style={{ backgroundColor: 'var(--vb-accent-strong)' }}
            >
              {profileInitials(selectedPinProfile.name)}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{selectedPinProfile.name}</p>
              <p className="text-xs truncate" style={{ color: 'var(--vb-text-muted)' }}>
                {roleLabel} · Trusted Terminal
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedPinProfile(null);
              setPin('');
              setError(null);
            }}
            className="px-2.5 py-1.5 rounded-full text-[11px] vb-btn-secondary inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3 h-3" />
            All Users
          </button>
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
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-semibold">Quick PIN (4-6 digits)</label>
            {selectedPinProfile.pinFailedAttempts > 0 && (
              <span className="text-[11px] font-semibold" style={{ color: 'var(--vb-warning)' }}>
                {selectedPinProfile.pinAttemptsRemaining} tries left
              </span>
            )}
          </div>
          <input
            type="password"
            autoFocus
            inputMode="numeric"
            maxLength={6}
            required
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="Enter 4-6 digit PIN"
            className="w-full px-3.5 py-2.5 text-sm vb-input tracking-wider"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setSelectedPinProfile(null);
              setPin('');
              setError(null);
              setInfoNotice(`Enter email & password for ${selectedPinProfile.name} below.`);
            }}
            className="text-xs font-semibold underline cursor-pointer"
            style={{ color: 'var(--vb-text-muted)' }}
          >
            Use email &amp; password instead
          </button>

          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
            {loading ? 'Switching...' : 'Switch with PIN'}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-4">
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

      {trustedDeviceCards.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--vb-text)' }}>
              <Users className="w-3.5 h-3.5" style={{ color: 'var(--vb-accent-strong)' }} />
              Quick Switch (Previously signed in on this browser)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {trustedDeviceCards.map((profile) => {
              const rMeta = ROLE_DEFINITIONS[mapServerRole(profile.role)];
              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => handleProfileClick(profile)}
                  className="text-left p-2.5 rounded-2xl border flex items-center gap-2.5 transition hover:opacity-95 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--vb-panel)',
                    borderColor: profile.canUsePinNow ? 'var(--vb-accent)' : 'var(--vb-line)',
                  }}
                >
                  <span
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                    style={{ backgroundColor: 'var(--vb-accent-strong)' }}
                  >
                    {profileInitials(profile.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold truncate">{profile.name}</p>
                    <p className="text-[10px] truncate" style={{ color: 'var(--vb-text-muted)' }}>
                      {rMeta.shortLabel} · {getProfileBadgeText(profile)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {infoNotice && (
        <div
          className="p-3 rounded-xl border text-xs flex items-start gap-2"
          style={{
            backgroundColor: 'var(--vb-warning-soft)',
            borderColor: 'var(--vb-line-gold)',
            color: 'var(--vb-warning)',
          }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{infoNotice}</span>
        </div>
      )}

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

      <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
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
          Forgot your password? Ask an Admin to reset it in Staff &amp; Roles.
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
      title="Switch Active Staff User"
      subtitle="Select a Quick PIN profile on this terminal or sign in with your work email and password."
      maxWidthClass="max-w-md"
    >
      <StaffLoginForm
        onSuccess={onClose}
        onCancel={onClose}
        cancelLabel="Cancel"
        submitLabel="Sign In"
        bannerTitle="Staff Portal"
        bannerBody="One active session per browser across all tabs. Previous user data has been cleared."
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
            Nakuru Main Plant · Staff Sign In
          </p>
        </div>

        <StaffLoginForm
          submitLabel="Sign In"
          bannerTitle="Staff Portal"
          bannerBody="Enter your work email and password, or tap your Quick PIN profile if verified on this device today."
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
