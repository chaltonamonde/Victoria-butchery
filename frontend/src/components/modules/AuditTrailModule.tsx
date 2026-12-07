import { Download, History, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { ModuleId, RoleId } from '../../types/domain';
import { exportRowsToCsv, formatNairobiTime } from '../../utils/formatters';
import { EmptyState, StatusPill } from '../ui/MotionPrimitives';

export function AuditTrailModule() {
  const { auditLog, pushToast } = useVictoriaStore();
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState<'all' | ModuleId>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | RoleId>('all');

  const filtered = useMemo(() => {
    return auditLog.filter((entry) => {
      if (moduleFilter !== 'all' && entry.module !== moduleFilter) return false;
      if (roleFilter !== 'all' && entry.actorRole !== roleFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        entry.actorName.toLowerCase().includes(q)
      );
    });
  }, [auditLog, moduleFilter, roleFilter, search]);

  const handleExport = () => {
    exportRowsToCsv(
      'victoria-butchery-audit-trail.csv',
      ['Timestamp', 'Actor', 'Role', 'Module', 'Action', 'Summary', 'Old Value', 'New Value'],
      filtered.map((a) => [
        a.timestamp,
        a.actorName,
        a.actorRole,
        a.module,
        a.action,
        a.summary,
        a.oldValue ?? '',
        a.newValue ?? '',
      ])
    );
    pushToast({ tone: 'success', title: 'Audit Trail Exported to CSV' });
  };

  return (
    <div className="space-y-6">
      <section className="vb-card-gold rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <History className="w-5 h-5" style={{ color: 'var(--vb-gold)' }} />
          <div>
            <h2 className="font-display text-xl font-semibold">Immutable Audit Trail</h2>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Records who performed every critical action, when (EAT), and exact old vs. new values.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExport}
          className="px-4 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
          style={{
            borderColor: 'var(--vb-line-gold)',
            backgroundColor: 'var(--vb-gold-soft)',
            color: 'var(--vb-gold-bright)',
          }}
        >
          <Download className="w-3.5 h-3.5" />
          Export Audit CSV ({filtered.length})
        </button>
      </section>

      <div className="vb-card rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--vb-text-soft)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by action, staff member, order # or batch..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border text-sm focus:outline-none"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
        </div>

        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value as 'all' | ModuleId)}
          className="px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: 'var(--vb-bg-elevated)',
            borderColor: 'var(--vb-line)',
            color: 'var(--vb-text)',
          }}
        >
          <option value="all">All Modules</option>
          <option value="orders">Orders</option>
          <option value="stock">Stock &amp; Cold Rooms</option>
          <option value="processing">Processing</option>
          <option value="purchases">Purchases</option>
          <option value="deliveries">Deliveries</option>
          <option value="customers">Customers</option>
          <option value="payments">Payments</option>
          <option value="reports">Reports / Expenses</option>
          <option value="users">Users &amp; Roles</option>
        </select>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'all' | RoleId)}
          className="px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: 'var(--vb-bg-elevated)',
            borderColor: 'var(--vb-line)',
            color: 'var(--vb-text)',
          }}
        >
          <option value="all">All Roles</option>
          <option value="admin">Admin</option>
          <option value="ops">Ops Manager</option>
          <option value="finance">Finance Manager</option>
          <option value="procurement">Procurement</option>
          <option value="cashier">Cashier</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={History}
          title="No audit events match this filter"
          description="Clear search or module filters to inspect the complete Victoria Butchery audit stream."
        />
      ) : (
        <section className="vb-card rounded-2xl overflow-hidden">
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
                  <th className="py-3 px-4">Timestamp (EAT)</th>
                  <th className="py-3 px-4">Actor &amp; Role</th>
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Summary</th>
                  <th className="py-3 px-4">Old → New</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((entry) => (
                  <tr key={entry.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                    <td className="py-3 px-4 whitespace-nowrap">{formatNairobiTime(entry.timestamp)}</td>
                    <td className="py-3 px-4 font-semibold whitespace-nowrap">
                      {entry.actorName}{' '}
                      <span className="font-normal" style={{ color: 'var(--vb-text-soft)' }}>
                        ({entry.actorRole})
                      </span>
                    </td>
                    <td className="py-3 px-4 uppercase text-[10px] font-mono">{entry.module}</td>
                    <td className="py-3 px-4">
                      <StatusPill label={entry.action} tone="gold" />
                    </td>
                    <td className="py-3 px-4">{entry.summary}</td>
                    <td className="py-3 px-4" style={{ color: 'var(--vb-text-muted)' }}>
                      {entry.oldValue} → {entry.newValue}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

