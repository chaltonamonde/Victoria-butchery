import { Check, Edit3, KeyRound, Plus, ShieldCheck, UserCheck, Users, X } from 'lucide-react';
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
        customers,
        getBranch,
        addStaffUser,
        updateStaffName,
        toggleStaffActive,
        resetUserPassword,
        adminResetUserPin,
        adminResetUser2fa,
        pushToast,
    } = useVictoriaStore();

    const [addOpen, setAddOpen] = useState(false);
    const [name, setName] = useState('');
    const [username, setUsername] = useState('');
    const [email, setEmail] = useState('');
    const [phone, setPhone] = useState('+254 7');
    const [password, setPassword] = useState('');
    const [userRole, setUserRole] = useState<RoleId>('cashier');
    const [branchId, setBranchId] = useState('');
    const [customerId, setCustomerId] = useState('');
    const effectiveBranchId = resolveOptionId(branchId, branches);
    const effectiveCustomerId = resolveOptionId(customerId, customers);
    const [formError, setFormError] = useState<string | null>(null);
    const [addBusy, setAddBusy] = useState(false);

    const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
    const [resetPwd, setResetPwd] = useState('');
    const [resetError, setResetError] = useState<string | null>(null);
    const [resetBusy, setResetBusy] = useState(false);
    const [renameTarget, setRenameTarget] = useState<StaffUser | null>(null);
    const [renameInput, setRenameInput] = useState('');
    const [usernameInput, setUsernameInput] = useState('');
    const [renameError, setRenameError] = useState<string | null>(null);
    const [renameBusy, setRenameBusy] = useState(false);
    const [rowBusyId, setRowBusyId] = useState<string | null>(null);

    const handleRenameSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!renameTarget || renameBusy) return;
        setRenameError(null);
        const trimmedName = renameInput.trim();
        if (trimmedName.length < 2) {
            setRenameError('Display Name: Enter a name of at least 2 characters.');
            return;
        }
        const trimmedUsername = usernameInput.trim().toLowerCase();
        if (
            trimmedUsername.length > 0 &&
            (trimmedUsername.length < 3 || trimmedUsername.length > 50 || !/^[a-z0-9._-]+$/.test(trimmedUsername))
        ) {
            setRenameError(
                'Login Username: Use 3-50 letters, numbers, dots (.), dashes (-), or underscores (_), with no spaces.'
            );
            return;
        }
        setRenameBusy(true);
        try {
            const res = await updateStaffName(
                renameTarget.id,
                trimmedName,
                trimmedUsername ? trimmedUsername : null
            );
            if (!res.ok) {
                setRenameError(res.message);
                return;
            }
            setRenameTarget(null);
            setRenameInput('');
            setUsernameInput('');
        } finally {
            setRenameBusy(false);
        }
    };

    const handleResetSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!resetTarget) return;
        setResetError(null);
        if (
            resetPwd.length < 10 ||
            !/[A-Z]/.test(resetPwd) ||
            !/[a-z]/.test(resetPwd) ||
            !/[0-9]/.test(resetPwd) ||
            !/[^A-Za-z0-9]/.test(resetPwd)
        ) {
            setResetError('Password must be at least 10 characters with an uppercase letter, lowercase letter, number, and symbol (like !@#).');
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

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (addBusy) return;
        setFormError(null);
        const cleanUsername = username.trim().toLowerCase();
        if (
            cleanUsername.length > 0 &&
            (cleanUsername.length < 3 || cleanUsername.length > 50 || !/^[a-z0-9._-]+$/.test(cleanUsername))
        ) {
            setFormError(
                'Login Username: Use 3-50 letters, numbers, dots (.), dashes (-), or underscores (_), with no spaces.'
            );
            return;
        }
        setAddBusy(true);
        try {
            const res = await addStaffUser({
                name,
                ...(cleanUsername ? { username: cleanUsername } : {}),
                email,
                phone,
                password: password || undefined,
                role: userRole,
                branchId: effectiveBranchId,
                ...(userRole === 'client' ? { customerId: effectiveCustomerId } : {}),
            });
            if (!res.ok) {
                setFormError(res.message);
                return;
            }
            setAddOpen(false);
            setName('');
            setUsername('');
            setEmail('');
            setPassword('');
        } finally {
            setAddBusy(false);
        }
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
                            Staff Logins, Passwords &amp; Permissions
                        </h2>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                            Purchases over KSh 250,000, wastage over 15 kg, and upward stock gains need Finance/Admin approval, while accounts over 30 days overdue with unpaid balances are blocked automatically.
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
                    className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                    <Plus className="w-4 h-4" />
                    Add Staff Member
                </button>
            </section>

            {/* Active Staff Roster */}
            <section className="vb-card rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: 'var(--vb-line)' }}>
                    <h3 className="font-display text-lg font-semibold">Victoria Butcheries Limited Staff Directory</h3>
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
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <p className="font-semibold">{u.name}</p>
                                            {u.username && (
                                                <span
                                                    className="px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold"
                                                    style={{
                                                        borderColor: 'var(--vb-line-gold)',
                                                        backgroundColor: 'var(--vb-gold-soft)',
                                                        color: 'var(--vb-gold)',
                                                    }}
                                                >
                                                    Login: {u.username}
                                                </span>
                                            )}
                                        </div>
                                        <p style={{ color: 'var(--vb-text-muted)' }}>
                                            {u.email} · {u.phone}
                                        </p>
                                    </td>
                                    <td className="py-3 px-4">
                                        <StatusPill label={ROLE_DEFINITIONS[u.role].label} tone="gold" />
                                    </td>
                                    <td className="py-3 px-4">{getBranch(u.branchId)?.name}</td>
                                    <td className="py-3 px-4" style={{ color: 'var(--vb-text-muted)' }}>
                                        {u.lastActiveAt ? formatNairobiTime(u.lastActiveAt) : 'Never signed in'}
                                    </td>
                                    <td className="py-3 px-4">
                                        <StatusPill
                                            label={u.active ? 'Active' : 'Suspended'}
                                            tone={u.active ? 'success' : 'danger'}
                                        />
                                    </td>
                                    <td className="py-3 px-4 text-right">
                                        <div className="inline-flex flex-wrap justify-end items-center gap-2">
                                            {role === 'admin' && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setRenameError(null);
                                                        setRenameInput(u.name);
                                                        setUsernameInput(u.username ?? '');
                                                        setRenameTarget(u);
                                                    }}
                                                    className="px-3 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                                    style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                                                >
                                                    <Edit3 className="w-3 h-3" />
                                                    Edit Login / Name
                                                </button>
                                            )}
                                            {sessionMode === 'live' && role === 'admin' && (
                                                <>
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
                                                    <button
                                                        type="button"
                                                        disabled={rowBusyId === u.id}
                                                        onClick={async () => {
                                                            setRowBusyId(u.id);
                                                            try {
                                                                await adminResetUserPin(u.id);
                                                            } catch (err) {
                                                                pushToast({
                                                                    tone: 'danger',
                                                                    title: 'Unable to Clear PIN',
                                                                    description: err instanceof Error ? err.message : 'Request failed.',
                                                                });
                                                            } finally {
                                                                setRowBusyId(null);
                                                            }
                                                        }}
                                                        className="px-3 py-1 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-45"
                                                        style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
                                                    >
                                                        Clear PIN
                                                    </button>
                                                    {(u.role === 'admin' || u.role === 'ops' || u.role === 'finance' || u.totpEnabled) && (
                                                        <button
                                                            type="button"
                                                            disabled={rowBusyId === u.id}
                                                            onClick={async () => {
                                                                setRowBusyId(u.id);
                                                                try {
                                                                    await adminResetUser2fa(u.id);
                                                                } catch (err) {
                                                                    pushToast({
                                                                        tone: 'danger',
                                                                        title: 'Unable to Reset 2-Step Login',
                                                                        description: err instanceof Error ? err.message : 'Request failed.',
                                                                    });
                                                                } finally {
                                                                    setRowBusyId(null);
                                                                }
                                                            }}
                                                            className="px-3 py-1 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-45"
                                                            style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
                                                        >
                                                            Reset 2FA
                                                        </button>
                                                    )}
                                                </>
                                            )}
                                            <button
                                                type="button"
                                                disabled={role !== 'admin' || rowBusyId === u.id}
                                                onClick={async () => {
                                                    setRowBusyId(u.id);
                                                    try {
                                                        await toggleStaffActive(u.id);
                                                    } finally {
                                                        setRowBusyId(null);
                                                    }
                                                }}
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
                    <h3 className="font-display text-lg font-semibold">What Each Role Can Do</h3>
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
                                <th className="py-3 px-4 text-center">Store / Intake</th>
                                <th className="py-3 px-4 text-center">Production</th>
                                <th className="py-3 px-4 text-center">Orders &amp; Stock</th>
                                <th className="py-3 px-4 text-center">Procurement</th>
                                <th className="py-3 px-4 text-center">Approve LPO / Payment</th>
                                <th className="py-3 px-4 text-center">Wastage &gt;15 kg</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rolesList.map((r) => (
                                <tr key={r.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                                    <td className="py-3 px-4 font-semibold">{r.label}</td>
                                    {[
                                        r.canViewCompanyProfit,
                                        Boolean(r.canManageStore),
                                        Boolean(r.canManageProduction),
                                        r.canEditStockAndOrders,
                                        Boolean(r.canEditPurchases),
                                        Boolean(r.canApproveLpoAndPayment ?? r.canApprovePOOver250k),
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
                                borderColor: 'var(--vb-danger)',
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
                            <label className="block text-xs font-semibold mb-1">
                                Login Username (Optional)
                            </label>
                            <input
                                type="text"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                placeholder="e.g. finance.brian"
                                className="w-full px-3 py-2 rounded-xl border text-sm font-mono"
                                style={{
                                    backgroundColor: 'var(--vb-bg-elevated)',
                                    borderColor: 'var(--vb-line)',
                                    color: 'var(--vb-text)',
                                }}
                            />
                        </div>
                        <div className="sm:col-span-2">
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
                                {branches
                                    .filter((b) => b.isCentralPlant || !b.retailStatus || b.retailStatus === 'ACTIVE')
                                    .map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                            </select>
                        </div>
                        {userRole === 'client' && (
                            <div className="sm:col-span-2">
                                <label className="block text-xs font-semibold mb-1">
                                    Linked Wholesale Customer Account (Client Sees Only Their Own Orders &amp; Statement)
                                </label>
                                <select
                                    required
                                    value={effectiveCustomerId}
                                    onChange={(e) => setCustomerId(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border text-sm"
                                    style={{
                                        backgroundColor: 'var(--vb-bg-elevated)',
                                        borderColor: 'var(--vb-line)',
                                        color: 'var(--vb-text)',
                                    }}
                                >
                                    {customers.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name} ({c.code})
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                        {sessionMode === 'live' && (
                            <div className="sm:col-span-2">
                                <label className="block text-xs font-semibold mb-1">
                                    Initial Password (min 10 chars, upper/lower/number/symbol)
                                </label>
                                <input
                                    type="password"
                                    required
                                    minLength={10}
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
                            className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={addBusy}
                            className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <UserCheck className="w-3.5 h-3.5" />
                            {addBusy ? 'Creating...' : 'Create Staff User'}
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
                                borderColor: 'var(--vb-danger)',
                                color: 'var(--vb-danger)',
                            }}
                        >
                            {resetError}
                        </div>
                    )}

                    <div>
                        <label className="block text-xs font-semibold mb-1">
                            New Password (min 10 chars, upper/lower/number/symbol)
                        </label>
                        <input
                            type="password"
                            required
                            minLength={10}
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
                            className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={resetBusy}
                            className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <KeyRound className="w-3.5 h-3.5" />
                            {resetBusy ? 'Resetting...' : 'Save New Password'}
                        </button>
                    </div>
                </form>
            </ModalShell>

            {/* Admin Edit User Name & Login Modal */}
            <ModalShell
                open={Boolean(renameTarget)}
                onClose={() => setRenameTarget(null)}
                title="Edit User Name & Login"
                subtitle={
                    renameTarget
                        ? `${renameTarget.email} · ${ROLE_DEFINITIONS[renameTarget.role].label}`
                        : ''
                }
                maxWidthClass="max-w-md"
            >
                <form onSubmit={handleRenameSubmit} noValidate className="space-y-4">
                    {renameError && (
                        <div
                            className="p-3 rounded-xl border text-xs"
                            style={{
                                backgroundColor: 'var(--vb-danger-soft)',
                                borderColor: 'var(--vb-danger)',
                                color: 'var(--vb-danger)',
                            }}
                        >
                            {renameError}
                        </div>
                    )}

                    <div>
                        <label className="block text-xs font-semibold mb-1">
                            Display / Staff Name
                        </label>
                        <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={120}
                            value={renameInput}
                            onChange={(e) => setRenameInput(e.target.value)}
                            placeholder="Enter display name"
                            className="w-full px-3 py-2 rounded-xl border text-sm"
                            style={{
                                backgroundColor: 'var(--vb-bg-elevated)',
                                borderColor: 'var(--vb-line)',
                                color: 'var(--vb-text)',
                            }}
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold mb-1">
                            Login Username (Optional)
                        </label>
                        <input
                            type="text"
                            maxLength={50}
                            autoCapitalize="none"
                            spellCheck={false}
                            value={usernameInput}
                            onChange={(e) => setUsernameInput(e.target.value)}
                            placeholder="e.g. finance.brian (leave blank for email only)"
                            className="w-full px-3 py-2 rounded-xl border text-sm font-mono"
                            style={{
                                backgroundColor: 'var(--vb-bg-elevated)',
                                borderColor: 'var(--vb-line)',
                                color: 'var(--vb-text)',
                            }}
                        />
                        <p className="text-[11px] mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                            The staff member can type this username (or their email) plus their password to log in. Use letters, numbers, dots (.), dashes (-), or underscores (_).
                        </p>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={() => setRenameTarget(null)}
                            className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={renameBusy}
                            className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <Edit3 className="w-3.5 h-3.5" />
                            {renameBusy ? 'Saving...' : 'Save Changes'}
                        </button>
                    </div>
                </form>
            </ModalShell>
        </div>
    );
}

