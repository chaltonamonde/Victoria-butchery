import { Check, KeyRound, Plus, ShieldCheck, UserCheck, Users, X } from 'lucide-react';
import { useState } from 'react';
import { ROLE_DEFINITIONS } from '../../data/seedData';
import { useVictoriaStore } from '../../store/storeContext';
import type { RoleId, StaffUser } from '../../types/domain';
import { formatNairobiTime, resolveOptionId } from '../../utils/formatters';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

export function UsersRolesModule() {
  const {
    role,
    sessionMode,
    staffUsers,
    branches,
    getBranch,
    addStaffUser,
    toggleStaffActive,
    resetUserPassword,
  } = useVictoriaStore();

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+254 7');
  const [password, setPassword] = useState('');
  const [userRole, setUserRole] = useState<RoleId>('cashier');
  const [branchId, setBranchId] = useState('');
  const effectiveBranchId = resolveOptionId(branchId, branches);
  const [formError, setFormError] = useState<string | null>(null);

  const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (resetPwd.length < 8) {
      setResetError('New password must be at least 8 characters.');
      return;
    }
    setResetBusy(true);
    try {
      await resetUserPassword(resetTarget.id, resetPwd);
      setResetTarget(null);
      setResetPwd('');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to reset staff password.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const res = addStaffUser({ name, email, phone, password: password || undefined, role: userRole, branchId: effectiveBranchId });
    if (!res.ok) {
      setFormError(res.message);
      return;
    }
    setAddOpen(false);
    setName('');
    setEmail('');
    setPassword('');
  };

  const rolesList = Object.values(ROLE_DEFINITIONS);

  return (
    <div className="space-y-6">
      {/* Governance Header */}
      <section className="vb-card-gold rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center border shrink-0"
            style={{
              backgroundColor: 'var(--vb-gold-soft)',
              borderColor: 'var(--vb-line-gold)',
              color: 'var(--vb-gold)',
            }}
          >
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-semibold">
              Staff Accounts, Roles &amp; Approval Thresholds
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
              Enforces PO &gt; KSh 250,000 Finance sign-off, Wastage &gt; 15 kg Ops approval, and &gt;30-day overdue credit hard blocks.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={role !== 'admin'}
          onClick={() => {
            setFormError(null);
            setAddOpen(true);
          }}
          className="px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
        >
          <Plus className="w-4 h-4" />
          Provision Staff Account
        </button>
      </section>

      {/* Active Staff Roster */}
      <section className="vb-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: 'var(--vb-line)' }}>
          <h3 className="font-display text-lg font-semibold">Victoria Butchery Staff Directory</h3>
          <StatusPill label={`${staffUsers.filter((u) => u.active).length} Active`} tone="success" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr
                className="border-b uppercase tracking-wider text-[10px]"
                style={{
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text-soft)',
                  backgroundColor: 'var(--vb-bg-elevated)',
                }}
              >
                <th className="py-3 px-4">Staff Member</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Assigned Branch</th>
                <th className="py-3 px-4">Last Activity (EAT)</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {staffUsers.map((u) => (
                <tr key={u.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                  <td className="py-3 px-4">
                    <p className="font-semibold">{u.name}</p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      {u.email} · {u.phone}
                    </p>
                  </td>
                  <td className="py-3 px-4">
                    <StatusPill label={ROLE_DEFINITIONS[u.role].label} tone="gold" />
                  </td>
                  <td className="py-3 px-4">{getBranch(u.branchId)?.name}</td>
                  <td className="py-3 px-4" style={{ color: 'var(--vb-text-muted)' }}>
                    {formatNairobiTime(u.lastActiveAt)}
                  </td>
                  <td className="py-3 px-4">
                    <StatusPill
                      label={u.active ? 'Active' : 'Suspended'}
                      tone={u.active ? 'success' : 'danger'}
                    />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      {sessionMode === 'live' && role === 'admin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setResetError(null);
                            setResetPwd('');
                            setResetTarget(u);
                          }}
                          className="px-3 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                        >
                          <KeyRound className="w-3 h-3" />
                          Reset Password
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={role !== 'admin'}
                        onClick={() => toggleStaffActive(u.id)}
                        className="px-3 py-1 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-40"
                        style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
                      >
                        {u.active ? 'Suspend' : 'Reactivate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* RBAC Matrix */}
      <section className="vb-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b flex items-center gap-2" style={{ borderColor: 'var(--vb-line)' }}>
          <ShieldCheck className="w-5 h-5" style={{ color: 'var(--vb-gold)' }} />
          <h3 className="font-display text-lg font-semibold">Role Permission Matrix</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr
                className="border-b uppercase tracking-wider text-[10px]"
                style={{
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text-soft)',
                  backgroundColor: 'var(--vb-bg-elevated)',
                }}
              >
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4 text-center">View Profit</th>
                <th className="py-3 px-4 text-center">Edit Stock/Orders</th>
                <th className="py-3 px-4 text-center">Approve PO &gt;250k</th>
                <th className="py-3 px-4 text-center">Credit Overrides</th>
                <th className="py-3 px-4 text-center">Wastage &gt;15 kg</th>
              </tr>
            </thead>
            <tbody>
              {rolesList.map((r) => (
                <tr key={r.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                  <td className="py-3 px-4 font-semibold">{r.label}</td>
                  {[
                    r.canViewCompanyProfit,
                    r.canEditStockAndOrders,
                    r.canApprovePOOver250k,
                    r.canApproveCreditOverride,
                    r.canApproveWastageOver15kg,
                  ].map((allowed, idx) => (
                    <td key={idx} className="py-3 px-4 text-center">
                      {allowed ? (
                        <Check className="w-4 h-4 mx-auto" style={{ color: 'var(--vb-success)' }} />
                      ) : (
                        <X className="w-4 h-4 mx-auto opacity-35" style={{ color: 'var(--vb-danger)' }} />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Provision User Modal */}
      <ModalShell
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Provision New Staff User"
        subtitle="Creates a role-scoped account stored securely via bcrypt and server-side RBAC."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'rgba(228,93,106,0.4)',
                color: 'var(--vb-danger)',
              }}
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Work Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@victoriabutchery.co.ke"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Phone</label>
              <input
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Role</label>
              <select
                value={userRole}
                onChange={(e) => setUserRole(e.target.value as RoleId)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {rolesList.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Primary Branch</label>
              <select
                value={effectiveBranchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            {sessionMode === 'live' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">
                  Initial Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter temporary staff password"
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text)',
                  }}
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
            >
              <UserCheck className="w-3.5 h-3.5" />
              Create Staff User
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Admin Password Reset Modal */}
      <ModalShell
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title="Reset Staff Password"
        subtitle={resetTarget ? `${resetTarget.name} · ${resetTarget.email}` : ''}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleResetSubmit} className="space-y-4">
          {resetError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'rgba(228,93,106,0.4)',
                color: 'var(--vb-danger)',
              }}
            >
              {resetError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">
              New Password (min 8 characters)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={resetPwd}
              onChange={(e) => setResetPwd(e.target.value)}
              placeholder="Enter new staff password"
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
              onClick={() => setResetTarget(null)}
              className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={resetBusy}
              className="px-5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
            >
              <KeyRound className="w-3.5 h-3.5" />
              {resetBusy ? 'Resetting...' : 'Save New Password'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

