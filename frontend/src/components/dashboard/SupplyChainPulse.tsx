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
      detail: `${grns.length} cold-intake GRN(s) verified at Nakuru dock`,
      icon: ClipboardCheck,
      targetModule: 'purchases',
    },
    {
      id: 'cold_storage',
      label: 'Cold Storage',
      metric: formatKg(coldStorageKg, 0),
      detail: `${stockBatches.length} active FEFO batches across 5 chillers/freezers`,
      icon: Snowflake,
      targetModule: 'stock',
    },
    {
      id: 'processed',
      label: 'Processed',
      metric: formatKg(processedKg, 0),
      detail: `${processingRuns.length} Nakuru deboning & cut runs completed`,
      icon: Sparkles,
      targetModule: 'processing',
    },
    {
      id: 'packed',
      label: 'Packed',
      metric: `${packedOrders.length} ${packedOrders.length === 1 ? 'batch' : 'batches'}`,
      detail: 'Vacuum-sealed trays, cartons & carcass orders staged',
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
      detail: 'M-Pesa, Cash & Bank receipts reconciled to ledger',
      icon: Wallet,
      targetModule: 'payments',
    },
  ];

  const activeStage = stages.find((s) => s.id === selectedStageId) ?? stages[2];

  return (
    <section className="vb-card-gold rounded-2xl p-5 relative overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center border"
            style={{
              backgroundColor: 'var(--vb-gold-soft)',
              borderColor: 'var(--vb-line-gold)',
              color: 'var(--vb-gold)',
            }}
          >
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold leading-tight">
              Live End-to-End Meat &amp; Cash Chain
            </h2>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Click any stage to inspect Nakuru-to-branch flow in real time
            </p>
          </div>
        </div>
        <span
          className="text-[11px] font-medium px-2.5 py-1 rounded-full border"
          style={{
            borderColor: 'var(--vb-line-gold)',
            backgroundColor: 'var(--vb-gold-soft)',
            color: 'var(--vb-gold)',
          }}
        >
          Nakuru HQ Hub · Africa/Nairobi
        </span>
      </div>

      {/* 9-stage horizontal scroll track */}
      <div className="overflow-x-auto pb-2">
        <div className="min-w-[840px] flex items-center justify-between gap-1.5 relative py-2">
          {stages.map((stage, idx) => {
            const Icon = stage.icon;
            const isSelected = stage.id === selectedStageId;
            return (
              <div key={stage.id} className="flex items-center flex-1 min-w-0">
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setSelectedStageId(stage.id)}
                  className="w-full rounded-xl p-2.5 text-left transition-all border cursor-pointer relative"
                  style={{
                    backgroundColor: isSelected ? 'var(--vb-gold-soft)' : 'var(--vb-bg-elevated)',
                    borderColor: isSelected ? 'var(--vb-gold)' : 'var(--vb-line)',
                  }}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <Icon
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: isSelected ? 'var(--vb-gold)' : 'var(--vb-text-muted)' }}
                    />
                    <span
                      className="text-[10px] font-mono opacity-70"
                      style={{ color: 'var(--vb-text-soft)' }}
                    >
                      0{idx + 1}
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold truncate">{stage.label}</p>
                  <p
                    className="text-xs font-semibold tabular-nums mt-0.5 truncate"
                    style={{ color: isSelected ? 'var(--vb-gold)' : 'var(--vb-text)' }}
                  >
                    {stage.metric}
                  </p>
                </motion.button>

                {idx < stages.length - 1 && (
                  <div className="px-0.5 shrink-0 flex items-center">
                    <motion.div
                      animate={{ x: [0, 3, 0], opacity: [0.45, 1, 0.45] }}
                      transition={{ repeat: Infinity, duration: 1.9, delay: idx * 0.14 }}
                    >
                      <ArrowRight className="w-3 h-3" style={{ color: 'var(--vb-gold)' }} />
                    </motion.div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected stage detail bar */}
      <div
        className="mt-3 pt-3 border-t flex flex-wrap items-center justify-between gap-3 text-xs"
        style={{ borderColor: 'var(--vb-line)' }}
      >
        <div className="flex items-center gap-2">
          <span
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: 'var(--vb-gold)' }}
          />
          <span className="font-semibold" style={{ color: 'var(--vb-gold)' }}>
            {activeStage.label}:
          </span>
          <span style={{ color: 'var(--vb-text-muted)' }}>{activeStage.detail}</span>
        </div>
        {roleMeta.allowedModules.includes(activeStage.targetModule) && (
          <button
            type="button"
            onClick={() => setActiveModule(activeStage.targetModule)}
            className="inline-flex items-center gap-1.5 font-semibold hover:underline cursor-pointer"
            style={{ color: 'var(--vb-gold)' }}
          >
            Open {activeStage.label} Module
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </section>
  );
}

