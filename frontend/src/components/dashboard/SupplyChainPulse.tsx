import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Package,
  ShoppingBag,
  Snowflake,
  Sparkles,
  Truck,
  Wallet,
  Wheat,
} from 'lucide-react';
import { useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes, formatKg } from '../../utils/formatters';
import { StatusPill } from '../ui/MotionPrimitives';

interface StageNode {
  id: string;
  label: string;
  metric: string;
  detail: string;
  icon: typeof Wheat;
  targetModule: 'purchases' | 'stock' | 'processing' | 'orders' | 'deliveries' | 'payments';
}

export function SupplyChainPulse() {
  const {
    purchaseOrders,
    grns,
    stockBatches,
    processingRuns,
    orders,
    roleMeta,
    setActiveModule,
  } = useVictoriaStore();

  const [selectedStageId, setSelectedStageId] = useState<string>('cold_storage');

  const sourcedKg = purchaseOrders
    .filter((p) => p.status !== 'rejected')
    .reduce((s, p) => s + p.items.reduce((x, i) => x + i.orderedKg, 0), 0);

  const receivedKg = grns.reduce((s, g) => s + g.totalWeightKg, 0);
  const coldStorageKg = stockBatches.reduce((s, b) => s + b.remainingKg, 0);
  const processedKg = processingRuns.reduce(
    (s, r) => s + r.outputs.reduce((x, o) => x + o.outputWeightKg, 0),
    0
  );

  const packedOrders = orders.filter((o) => o.status === 'packing' || o.status === 'approved');
  const orderedCount = orders.length;
  const dispatchedOrders = orders.filter((o) => o.status === 'dispatched');
  const deliveredOrders = orders.filter((o) => o.status === 'delivered');

  const stages: StageNode[] = [
    {
      id: 'sourced',
      label: 'Sourced',
      metric: formatKg(sourcedKg, 0),
      detail: `${purchaseOrders.length} active ranch/abattoir POs across Rift Valley`,
      icon: Wheat,
      targetModule: 'purchases',
    },
    {
      id: 'received',
      label: 'Received',
      metric: formatKg(receivedKg, 0),
      detail: `${grns.length} supplier deliveries received at Nakuru dock`,
      icon: ClipboardCheck,
      targetModule: 'purchases',
    },
    {
      id: 'cold_storage',
      label: 'In Store',
      metric: formatKg(coldStorageKg, 0),
      detail: `${stockBatches.length} active batches across Store locations`,
      icon: Snowflake,
      targetModule: 'stock',
    },
    {
      id: 'processed',
      label: 'Production',
      metric: formatKg(processedKg, 0),
      detail: `${processingRuns.length} production usage & output log(s) completed`,
      icon: Sparkles,
      targetModule: 'processing',
    },
    {
      id: 'packed',
      label: 'Ready / Staged',
      metric: `${packedOrders.length} ${packedOrders.length === 1 ? 'order' : 'orders'}`,
      detail: 'Approved orders weighed, invoiced & staged for dispatch',
      icon: Package,
      targetModule: 'orders',
    },
    {
      id: 'ordered',
      label: 'Ordered',
      metric: `${orderedCount} ${orderedCount === 1 ? 'order' : 'orders'}`,
      detail: 'Tier-priced B2B, supermarket & branch orders in queue',
      icon: ShoppingBag,
      targetModule: 'orders',
    },
    {
      id: 'dispatched',
      label: 'Dispatched',
      metric: `${dispatchedOrders.length} ${dispatchedOrders.length === 1 ? 'truck' : 'trucks'}`,
      detail: 'Manual reefer dispatch routes across Nakuru -> Nairobi -> Mombasa',
      icon: Truck,
      targetModule: 'deliveries',
    },
    {
      id: 'delivered',
      label: 'Delivered',
      metric: `${deliveredOrders.length} signed`,
      detail: 'Delivery notes signed & customer receivables finalized',
      icon: CheckCircle2,
      targetModule: 'orders',
    },
    {
      id: 'paid',
      label: 'Paid',
      metric: roleMeta.canViewCompanyProfit
        ? formatKes(deliveredOrders.reduce((s, o) => s + o.totalKes, 0))
        : `${deliveredOrders.length} settled`,
      detail: 'M-Pesa, Cash & Bank receipts recorded in cashier ledger',
      icon: Wallet,
      targetModule: 'payments',
    },
  ];

  const visibleStages = stages.filter((s) => roleMeta.allowedModules.includes(s.targetModule));
  const activeStage = visibleStages.find((s) => s.id === selectedStageId) ?? visibleStages[0];

  return (
    <section className="vb-card rounded-[20px] p-5 relative overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full vb-icon-circle flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" strokeWidth={1.65} />
          </div>
          <div>
            <h2 className="text-[15px] font-bold tracking-tight leading-tight">
              How Meat Moves From Farm to Paid
            </h2>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Click any step below to see today&apos;s counts and open that screen
            </p>
          </div>
        </div>
        <StatusPill label="Nakuru Main Plant · EAT" tone="gold" />
      </div>

      {/* Responsive role-scoped supply-chain pipeline */}
      <div className="overflow-x-auto pb-2">
        <div
          className={`${
            visibleStages.length > 5 ? 'min-w-[780px] lg:min-w-0' : 'min-w-0'
          } flex items-center justify-between gap-1.5 relative py-1`}
        >
          {visibleStages.map((stage, idx) => {
            const Icon = stage.icon;
            const isSelected = activeStage?.id === stage.id;
            return (
              <div key={stage.id} className="flex items-center flex-1 min-w-0">
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setSelectedStageId(stage.id)}
                  className="w-full rounded-2xl p-2.5 text-left transition-all border cursor-pointer relative"
                  style={{
                    background: isSelected ? 'var(--vb-accent-gradient)' : 'var(--vb-panel-solid)',
                    borderColor: isSelected ? 'transparent' : 'var(--vb-line)',
                    color: isSelected ? '#ffffff' : 'var(--vb-text)',
                  }}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <Icon
                      className="w-3.5 h-3.5 shrink-0"
                      strokeWidth={1.7}
                      style={{ color: isSelected ? '#ffffff' : 'var(--vb-accent-strong)' }}
                    />
                    <span
                      className="text-[10px] font-mono"
                      style={{ color: isSelected ? 'rgba(255,255,255,0.85)' : 'var(--vb-text-soft)' }}
                    >
                      0{idx + 1}
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold truncate">{stage.label}</p>
                  <p className="text-xs font-bold tabular-nums mt-0.5 truncate">{stage.metric}</p>
                </motion.button>

                {idx < visibleStages.length - 1 && (
                  <div className="px-0.5 shrink-0 flex items-center">
                    <ArrowRight
                      className="w-3 h-3"
                      strokeWidth={1.75}
                      style={{ color: 'var(--vb-accent)' }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected stage detail bar */}
      {activeStage && (
        <div
          className="mt-3 pt-3 border-t flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{ borderColor: 'var(--vb-line)' }}
        >
          <div className="flex items-center gap-2">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: 'var(--vb-accent-strong)' }}
            />
            <span className="font-bold" style={{ color: 'var(--vb-accent-strong)' }}>
              {activeStage.label}:
            </span>
            <span style={{ color: 'var(--vb-text-muted)' }}>{activeStage.detail}</span>
          </div>
          {roleMeta.allowedModules.includes(activeStage.targetModule) && (
            <button
              type="button"
              onClick={() => setActiveModule(activeStage.targetModule)}
              className="inline-flex items-center gap-1.5 font-semibold hover:underline cursor-pointer"
              style={{ color: 'var(--vb-accent-strong)' }}
            >
              Open {activeStage.label} Page
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
