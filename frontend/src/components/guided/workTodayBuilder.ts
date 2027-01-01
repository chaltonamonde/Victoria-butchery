import type {
  ApprovalRequest,
  ButcheryDailySale,
  CashTransaction,
  Customer,
  DeliveryDispatch,
  GoodsReceivedNote,
  ModuleId,
  MpesaC2bTransactionItem,
  Order,
  PaymentRecord,
  PaymentVoucher,
  ProcessingRun,
  Product,
  ProductionStockRequest,
  PurchaseOrder,
  RoleId,
  ShiftHandover,
  StockBatch,
  StockRequisition,
  StoreMovement,
  SupplierInvoice,
  WastageAdjustment,
} from '../../types/domain';
import {
  getInvoicesReadyToPay,
  getInvoicesSentBackToProcurement,
  getInvoicesWaitingFinanceApproval,
  getLposReadyForInvoiceUpload,
  getLposReadyForStoreGrn,
  getLposReadyToSendSupplier,
  getLposSentBackToProcurement,
  getLposWaitingDirectorApproval,
  getLposWaitingFinanceApproval,
  getLposWaitingFinanceRelease,
  getLposWaitingManagerApproval,
  getRequisitionsApprovedForLpo,
  getRequisitionsSentBackToStore,
  getRequisitionsWaitingProcurement,
  getGrnsApprovedForVoucher,
  getGrnsReadyToSend,
  getGrnsReturnedToStore,
  getGrnsWaitingProcurement,
  getVouchersPendingAdmin,
  getVouchersReadyToPay,
  LPO_PLAIN_LABELS,
  resolveLpoStatus,
  resolveRequisitionStatus,
  rolePlainLabel,
} from '../../lib/purchasingWorkflow';
import { formatKes, formatKg } from '../../utils/formatters';

export interface DoNowTask {
  title: string;
  reason: string;
  buttonLabel: string;
  targetModule: ModuleId;
  targetSection: string;
  referenceId?: string;
  urgency: 'urgent' | 'normal' | 'done';
}

export interface ChecklistTask {
  id: string;
  label: string;
  detail: string;
  done: boolean;
  targetModule: ModuleId;
  targetSection: string;
  actionLabel?: string;
}

export interface WaitingItem {
  id: string;
  title: string;
  waitingOn: string;
  message: string;
  waitedText: string;
  tone: 'warning' | 'info' | 'danger';
  targetModule?: ModuleId;
  targetSection?: string;
  referenceId?: string;
}

export interface WorkTodayPlan {
  greeting: string;
  todayLabel: string;
  todayKey: string;
  rolePlainTitle: string;
  doNow: DoNowTask;
  checklist: ChecklistTask[];
  doneCount: number;
  totalCount: number;
  waiting: WaitingItem[];
  endOfDay: {
    submitText: string;
    handTo: string;
    carryToTomorrow: string[];
    isSubmittedToday: boolean;
    submittedAt?: string;
  };
}

export function getNairobiTodayKey(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function getNairobiGreeting(now: Date = new Date()): string {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    hour: '2-digit',
    hour12: false,
  }).format(now);
  const hour = Number(hourStr);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function formatNairobiDayLabel(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(now);
}

export function isSameNairobiDay(isoDate?: string | null, todayKey?: string): boolean {
  if (!isoDate) return false;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return false;
  const key = todayKey ?? getNairobiTodayKey();
  return getNairobiTodayKey(parsed) === key;
}

export function formatWaitDuration(isoDate?: string | null, nowMs: number = Date.now()): string {
  if (!isoDate) return 'Just now';
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return 'Just now';
  const diffMs = Math.max(0, nowMs - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins === 1) return '1 min';
  if (mins < 60) return `${mins} mins`;
  const hours = Math.floor(mins / 60);
  if (hours === 1) return '1 hour';
  if (hours < 24) return `${hours} hours`;
  const days = Math.floor(hours / 24);
  if (days === 1) return '1 day';
  return `${days} days`;
}

export interface BuildWorkTodayInput {
  role: RoleId;
  products: Product[];
  stockBatches: StockBatch[];
  purchaseOrders: PurchaseOrder[];
  grns: GoodsReceivedNote[];
  stockRequisitions: StockRequisition[];
  productionRequests?: ProductionStockRequest[];
  storeMovements: StoreMovement[];
  wastageAdjustments: WastageAdjustment[];
  approvals: ApprovalRequest[];
  processingRuns: ProcessingRun[];
  supplierInvoices: SupplierInvoice[];
  paymentVouchers?: PaymentVoucher[];
  cashTransactions: CashTransaction[];
  butcheryDailySales: ButcheryDailySale[];
  orders: Order[];
  deliveries: DeliveryDispatch[];
  customers: Customer[];
  payments: PaymentRecord[];
  mpesaC2bInbox: MpesaC2bTransactionItem[];
  todayHandover: ShiftHandover | null;
  teamHandoversToday: ShiftHandover[];
  now?: Date;
}

export function buildMyWorkToday(input: BuildWorkTodayInput): WorkTodayPlan {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const todayKey = getNairobiTodayKey(now);
  const greeting = getNairobiGreeting(now);
  const todayLabel = formatNairobiDayLabel(now);
  const hasHandoverToday = Boolean(
    input.todayHandover && input.todayHandover.dateKey === todayKey
  );

  // =========================================================================
  // ROLE 1: STORE
  // =========================================================================
  if (input.role === 'store') {
    const storeBatches = input.stockBatches.filter((b) => b.locationStage === 'STORE');
    const pendingProductionOrders = (input.productionRequests ?? []).filter(
      (r) => r.status === 'PENDING_STORE_REVIEW'
    );
    const pendingButcheryDispatches = input.storeMovements.filter(
      (m) => m.movementType === 'STORE_TO_BUTCHERY' && m.status === 'pending'
    );
    const pendingOrderDispatches = input.storeMovements.filter(
      (m) => m.movementType === 'STORE_TO_ORDER' && m.status === 'pending'
    );
    const storeBatchesReady = storeBatches.filter((b) => b.remainingKg - b.reservedKg > 0.05);

    const freeKgByProduct = new Map<string, number>();
    for (const batch of storeBatches) {
      const free = Math.max(0, batch.remainingKg - batch.reservedKg);
      freeKgByProduct.set(batch.productId, (freeKgByProduct.get(batch.productId) ?? 0) + free);
    }

    const incomingReturns = input.storeMovements.filter(
      (m) => m.movementType === 'PRODUCTION_TO_STORE' && m.status === 'pending'
    );
    const openSupplierDeliveries = getLposReadyForStoreGrn(input.purchaseOrders);
    const returnedGrns = getGrnsReturnedToStore(input.grns);
    const readyToSendGrns = getGrnsReadyToSend(input.grns);
    const sentBackRequisitions = getRequisitionsSentBackToStore(input.stockRequisitions);
    const draftRequisitions = input.stockRequisitions.filter(
      (r) => resolveRequisitionStatus(r) === 'DRAFT'
    );
    const pendingRequisitions = getRequisitionsWaitingProcurement(input.stockRequisitions);
    const approvedRequisitions = input.stockRequisitions.filter((r) => {
      const wf = resolveRequisitionStatus(r);
      return wf === 'APPROVED_FOR_LPO' || wf === 'LPO_CREATED';
    });

    const coveredProductIds = new Set<string>();
    for (const req of [...pendingRequisitions, ...approvedRequisitions]) {
      for (const line of req.items) coveredProductIds.add(line.productId);
    }
    for (const po of openSupplierDeliveries) {
      for (const line of po.items) coveredProductIds.add(line.productId);
    }

    const lowStockNeedingRequest = input.products.filter((p) => {
      if (p.reorderLevelKg <= 0) return false;
      const free = freeKgByProduct.get(p.id) ?? 0;
      return free <= p.reorderLevelKg && !coveredProductIds.has(p.id);
    });

    const issuedTodayToProduction = input.storeMovements.filter(
      (m) => m.movementType === 'STORE_TO_PRODUCTION' && isSameNairobiDay(m.createdAt, todayKey)
    );
    const pendingSentToProduction = input.storeMovements.filter(
      (m) => m.movementType === 'STORE_TO_PRODUCTION' && m.status === 'pending'
    );
    const grnsReceivedToday = input.grns.filter((g) => isSameNairobiDay(g.receivedAt, todayKey));
    const returnsAcceptedToday = input.storeMovements.filter(
      (m) =>
        m.movementType === 'PRODUCTION_TO_STORE' &&
        m.status === 'completed' &&
        isSameNairobiDay(m.receivedAt ?? m.createdAt, todayKey)
    );
    const pendingWastage = input.wastageAdjustments.filter(
      (w) => w.status === 'pending_ops_approval'
    );
    const pendingGainChecks = input.approvals.filter(
      (a) => a.status === 'pending' && a.type === 'stock_reconcile_gain'
    );

    let doNow: DoNowTask;
    if (sentBackRequisitions.length > 0) {
      const first = sentBackRequisitions[0];
      doNow = {
        title: `Fix Request ${first.reqNumber} and send it again`,
        reason: `Sent back with a note: "${first.rejectionReason ?? 'Please check the items and amounts'}". Tap the button below to fix and send again.`,
        buttonLabel: 'Fix & send request again',
        targetModule: 'stock',
        targetSection: 'fix_requisition',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (incomingReturns.length > 0) {
      const first = incomingReturns[0];
      doNow = {
        title: `Accept ${incomingReturns.length} meat return${incomingReturns.length > 1 ? 's' : ''} from Production`,
        reason: `Production sent ${formatKg(first.quantityKg)} back to Store. Check the weight and place it into a cold room.`,
        buttonLabel: 'Accept returned meat',
        targetModule: 'stock',
        targetSection: 'accept_returns',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (returnedGrns.length > 0) {
      const first = returnedGrns[0];
      doNow = {
        title: `Fix returned GRN ${first.grnNumber} & resend to Procurement`,
        reason: `Procurement returned GRN ${first.grnNumber}: "${first.procurementReturnReason ?? 'Check delivery note or condition'}". Fix details and send again.`,
        buttonLabel: 'Fix & resend GRN',
        targetModule: 'stock',
        targetSection: 'receive_meat',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (openSupplierDeliveries.length > 0) {
      const first = openSupplierDeliveries[0];
      doNow = {
        title: `Receive meat from supplier (${openSupplierDeliveries.length} order${openSupplierDeliveries.length > 1 ? 's' : ''} ready)`,
        reason: `Order ${first.poNumber} is awaiting delivery. Weigh the meat when the truck arrives, check freshness, and print & send GRN.`,
        buttonLabel: 'Receive meat',
        targetModule: 'stock',
        targetSection: 'receive_meat',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (readyToSendGrns.length > 0) {
      const first = readyToSendGrns[0];
      doNow = {
        title: `Print & send GRN ${first.grnNumber} to Procurement`,
        reason: `You received meat on ${first.grnNumber}. Print the numbered GRN and send it to Procurement for 3-way check.`,
        buttonLabel: 'Send GRN to Procurement',
        targetModule: 'stock',
        targetSection: 'receive_meat',
        referenceId: first.id,
        urgency: 'normal',
      };
    } else if (draftRequisitions.length > 0) {
      const first = draftRequisitions[0];
      doNow = {
        title: `Send saved Request ${first.reqNumber} to Procurement`,
        reason: `You saved "${first.title}" as a draft. Send it now so Procurement can order the meat.`,
        buttonLabel: 'Send request to buy',
        targetModule: 'stock',
        targetSection: 'ask_to_buy',
        referenceId: first.id,
        urgency: 'normal',
      };
    } else if (lowStockNeedingRequest.length > 0) {
      const preview = lowStockNeedingRequest
        .slice(0, 3)
        .map((p) => p.name)
        .join(', ');
      doNow = {
        title: `Ask to buy low stock (${lowStockNeedingRequest.length} cut${lowStockNeedingRequest.length > 1 ? 's' : ''} running low)`,
        reason: `${preview}${lowStockNeedingRequest.length > 3 ? ' and more' : ''} ${lowStockNeedingRequest.length === 1 ? 'is' : 'are'} running low. Send a Request to buy to Procurement.`,
        buttonLabel: 'Ask to buy stock',
        targetModule: 'stock',
        targetSection: 'ask_to_buy',
        urgency: 'normal',
      };
    } else if (issuedTodayToProduction.length === 0 && storeBatchesReady.length > 0) {
      doNow = {
        title: 'Give meat to Production for today',
        reason: 'Production needs meat from Store cold rooms to cut and pack orders.',
        buttonLabel: 'Give meat to Production',
        targetModule: 'stock',
        targetSection: 'issue_production',
        urgency: 'normal',
      };
    } else if (!hasHandoverToday) {
      doNow = {
        title: 'All main Store jobs are up to date',
        reason: 'When your shift ends, tap "Finish my day" to send your daily report to the Manager.',
        buttonLabel: 'Finish my day',
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        urgency: 'done',
      };
    } else {
      doNow = {
        title: 'Your work for today is finished!',
        reason: 'Your End-of-Day summary was sent to your Manager. You can still check Store meat any time.',
        buttonLabel: 'View meat in Store',
        targetModule: 'stock',
        targetSection: 'stock_list',
        urgency: 'done',
      };
    }

    const checklist: ChecklistTask[] = [
      {
        id: 'store_receive_meat',
        label: 'Receive waiting meat from suppliers',
        detail:
          openSupplierDeliveries.length === 0
            ? grnsReceivedToday.length > 0
              ? `${grnsReceivedToday.length} delivery received today`
              : 'No supplier truck waiting right now'
            : `${openSupplierDeliveries.length} approved supplier order${openSupplierDeliveries.length > 1 ? 's' : ''} waiting`,
        done: openSupplierDeliveries.length === 0,
        targetModule: 'stock',
        targetSection: 'receive_meat',
        actionLabel: 'Receive meat',
      },
      {
        id: 'store_accept_returns',
        label: 'Accept meat returned from Production',
        detail:
          incomingReturns.length === 0
            ? returnsAcceptedToday.length > 0
              ? `${returnsAcceptedToday.length} return checked in today`
              : 'No meat waiting from Production'
            : `${incomingReturns.length} return${incomingReturns.length > 1 ? 's' : ''} waiting to be put in a cold room`,
        done: incomingReturns.length === 0,
        targetModule: 'stock',
        targetSection: 'accept_returns',
        actionLabel: 'Accept returns',
      },
      {
        id: 'store_issue_production',
        label: "Give today's meat to Production",
        detail:
          issuedTodayToProduction.length > 0
            ? `${issuedTodayToProduction.length} batch${issuedTodayToProduction.length > 1 ? 'es' : ''} given to Production today`
            : storeBatchesReady.length === 0
              ? 'No free meat in Store yet — receive meat first'
              : 'Give meat from cold room to Production',
        done: issuedTodayToProduction.length > 0 || storeBatchesReady.length === 0,
        targetModule: 'stock',
        targetSection: 'issue_production',
        actionLabel: 'Give meat',
      },
      {
        id: 'store_check_low_stock',
        label: 'Check low stock & send Request to buy',
        detail:
          sentBackRequisitions.length > 0
            ? `${sentBackRequisitions.length} sent-back request needs fixing`
            : draftRequisitions.length > 0
              ? `${draftRequisitions.length} saved draft waiting to be sent`
              : lowStockNeedingRequest.length > 0
                ? `${lowStockNeedingRequest.length} cut${lowStockNeedingRequest.length > 1 ? 's' : ''} running low — ask to buy`
                : 'Stock levels checked and requests up to date',
        done:
          lowStockNeedingRequest.length === 0 &&
          sentBackRequisitions.length === 0 &&
          draftRequisitions.length === 0,
        targetModule: 'stock',
        targetSection: sentBackRequisitions.length > 0 ? 'fix_requisition' : 'ask_to_buy',
        actionLabel: sentBackRequisitions.length > 0 ? 'Fix request' : 'Ask to buy',
      },
      {
        id: 'store_finish_day',
        label: 'Send End-of-Day summary to Manager',
        detail: hasHandoverToday
          ? 'Sent to Manager today'
          : 'Tap "Finish my day" before you leave',
        done: hasHandoverToday,
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        actionLabel: 'Finish my day',
      },
    ];

    const waiting: WaitingItem[] = [];
    for (const req of pendingRequisitions) {
      waiting.push({
        id: `req-wait-${req.id}`,
        title: `Request to buy ${req.reqNumber} — ${req.title}`,
        waitingOn: 'Procurement',
        message: 'Sent to Procurement. Please wait. You will be told when it is approved.',
        waitedText: formatWaitDuration(req.submittedAt ?? req.createdAt, nowMs),
        tone: 'warning',
        targetModule: 'stock',
        targetSection: 'ask_to_buy',
        referenceId: req.id,
      });
    }
    for (const req of approvedRequisitions) {
      const linkedPo = input.purchaseOrders.find(
        (po) => po.requisitionId === req.id && resolveLpoStatus(po) !== 'REJECTED'
      );
      const poWf = linkedPo ? resolveLpoStatus(linkedPo) : null;
      const alreadyReceivableOrDone =
        poWf === 'SENT_TO_SUPPLIER' ||
        poWf === 'PARTIALLY_RECEIVED' ||
        poWf === 'GOODS_RECEIVED' ||
        poWf === 'CLOSED_PAID';
      if (!alreadyReceivableOrDone) {
        waiting.push({
          id: `req-appr-${req.id}`,
          title: `Request ${req.reqNumber} — ${req.title}`,
          waitingOn:
            poWf === 'PENDING_FINANCE_APPROVAL'
              ? 'Finance (Step 4)'
              : poWf === 'PENDING_MANAGER_APPROVAL'
                ? 'Manager (Step 5)'
                : poWf === 'PENDING_DIRECTOR_APPROVAL'
                  ? 'Director (Step 6)'
                  : poWf === 'PENDING_FINANCE_RELEASE'
                    ? 'Finance Release (Step 7)'
                    : poWf === 'READY_TO_SEND_SUPPLIER'
                      ? 'Procurement to Send'
                      : 'Procurement to Make LPO',
          message: poWf
            ? `Order ${linkedPo!.poNumber}: ${LPO_PLAIN_LABELS[poWf]}. You will be told once it is sent to the supplier.`
            : 'Approved! Procurement is making the LPO. You will be told when meat is on the way.',
          waitedText: formatWaitDuration(linkedPo?.submittedAt ?? req.reviewedAt ?? req.createdAt, nowMs),
          tone: 'info',
          targetModule: 'stock',
          targetSection: 'ask_to_buy',
          referenceId: req.id,
        });
      }
    }
    for (const req of pendingProductionOrders) {
      const prodName = input.products.find((p) => p.id === req.productId)?.name ?? 'Meat stock';
      waiting.push({
        id: `prod-req-${req.id}`,
        title: `Production stock order ${req.requestCode} — ${formatKg(req.requestedKg)} ${prodName}`,
        waitingOn: 'Store Review',
        message: 'Production asked for stock from Store. Review and approve or issue it.',
        waitedText: formatWaitDuration(req.createdAt, nowMs),
        tone: 'warning',
        targetModule: 'stock',
        targetSection: 'store_distribution',
        referenceId: req.id,
      });
    }
    for (const mov of pendingSentToProduction) {
      const prodName = input.products.find((p) => p.id === mov.productId)?.name ?? 'Meat batch';
      waiting.push({
        id: `mov-wait-${mov.id}`,
        title: `${formatKg(mov.quantityKg)} ${prodName} sent to Production (${mov.movementCode})`,
        waitingOn: 'Production',
        message: 'Sent to Production. Waiting for Production to confirm they received it.',
        waitedText: formatWaitDuration(mov.createdAt, nowMs),
        tone: 'info',
        targetModule: 'stock',
        targetSection: 'issue_production',
        referenceId: mov.id,
      });
    }
    for (const mov of pendingButcheryDispatches) {
      const prodName = input.products.find((p) => p.id === mov.productId)?.name ?? 'Meat batch';
      waiting.push({
        id: `mov-btch-${mov.id}`,
        title: `${formatKg(mov.quantityKg)} ${prodName} sent to Butchery (${mov.movementCode})`,
        waitingOn: 'Butchery Counter',
        message: 'Sent to Butchery outlet. Waiting for counter staff to confirm receipt.',
        waitedText: formatWaitDuration(mov.createdAt, nowMs),
        tone: 'info',
        targetModule: 'stock',
        targetSection: 'store_distribution',
        referenceId: mov.id,
      });
    }
    for (const mov of pendingOrderDispatches) {
      const prodName = input.products.find((p) => p.id === mov.productId)?.name ?? 'Meat batch';
      waiting.push({
        id: `mov-ord-${mov.id}`,
        title: `${formatKg(mov.quantityKg)} ${prodName} sent to Order (${mov.movementCode})`,
        waitingOn: 'Delivery & Client Sign-off',
        message: 'Dispatched from Store for a client order. Waiting for delivery confirmation.',
        waitedText: formatWaitDuration(mov.createdAt, nowMs),
        tone: 'info',
        targetModule: 'stock',
        targetSection: 'store_distribution',
        referenceId: mov.id,
      });
    }
    for (const w of pendingWastage) {
      const prodName = input.products.find((p) => p.id === w.productId)?.name ?? 'Meat';
      waiting.push({
        id: `wst-wait-${w.id}`,
        title: `Spoilt / lost meat report (${formatKg(w.quantityKg)} ${prodName})`,
        waitingOn: 'Finance',
        message: 'Sent to Finance. Please wait. You will be told when it is approved.',
        waitedText: formatWaitDuration(w.createdAt, nowMs),
        tone: 'warning',
        targetModule: 'stock',
        targetSection: 'wastage',
        referenceId: w.id,
      });
    }
    for (const apr of pendingGainChecks) {
      waiting.push({
        id: `apr-wait-${apr.id}`,
        title: `Stock count check (${apr.metricBadge})`,
        waitingOn: 'Finance',
        message: 'Sent to Finance. Please wait. You will be told when it is approved.',
        waitedText: formatWaitDuration(apr.requestedAt, nowMs),
        tone: 'warning',
        targetModule: 'stock',
        targetSection: 'stock_list',
        referenceId: apr.id,
      });
    }

    const carryToTomorrow: string[] = [];
    if (openSupplierDeliveries.length > 0) {
      carryToTomorrow.push(`${openSupplierDeliveries.length} approved supplier delivery still expected`);
    }
    if (incomingReturns.length > 0) {
      carryToTomorrow.push(`${incomingReturns.length} meat return from Production still waiting`);
    }
    if (pendingRequisitions.length > 0) {
      carryToTomorrow.push(`${pendingRequisitions.length} Request to buy waiting for Procurement`);
    }
    if (pendingSentToProduction.length > 0) {
      carryToTomorrow.push(`${pendingSentToProduction.length} meat transfer waiting for Production`);
    }
    if (pendingWastage.length > 0) {
      carryToTomorrow.push(`${pendingWastage.length} spoilt meat report waiting for Finance`);
    }
    if (lowStockNeedingRequest.length > 0) {
      carryToTomorrow.push(`${lowStockNeedingRequest.length} low-stock cut still needs a Request to buy`);
    }

    const doneCount = checklist.filter((c) => c.done).length;
    return {
      greeting,
      todayLabel,
      todayKey,
      rolePlainTitle: 'Store & Cold Room',
      doNow,
      checklist,
      doneCount,
      totalCount: checklist.length,
      waiting,
      endOfDay: {
        submitText: 'Check what you finished today and send your daily report before leaving.',
        handTo: 'Manager (Operations)',
        carryToTomorrow,
        isSubmittedToday: hasHandoverToday,
        submittedAt: input.todayHandover?.submittedAt,
      },
    };
  }

  // =========================================================================
  // ROLE 2: PRODUCTION
  // =========================================================================
  if (input.role === 'production') {
    const incomingFromStore = input.storeMovements.filter(
      (m) => m.movementType === 'STORE_TO_PRODUCTION' && m.status === 'pending'
    );
    const prodFloorBatches = input.stockBatches.filter(
      (b) => b.locationStage === 'PRODUCTION' && b.remainingKg - b.reservedKg > 0.05
    );
    const rawFloorBatches = prodFloorBatches.filter((b) => {
      const p = input.products.find((x) => x.id === b.productId);
      return p?.isRawInput ?? b.sourceType === 'grn';
    });
    const finishedFloorBatches = prodFloorBatches.filter((b) => b.sourceType === 'processing');
    const runsToday = input.processingRuns.filter((r) => isSameNairobiDay(r.createdAt, todayKey));
    const sentOutToday = input.storeMovements.filter(
      (m) =>
        (m.movementType === 'PRODUCTION_TO_STORE' ||
          m.movementType === 'PRODUCTION_TO_BUTCHERY' ||
          m.movementType === 'PRODUCTION_TO_ORDER') &&
        isSameNairobiDay(m.createdAt, todayKey)
    );
    const waitingStoreToAccept = input.storeMovements.filter(
      (m) => m.movementType === 'PRODUCTION_TO_STORE' && m.status === 'pending'
    );

    let doNow: DoNowTask;
    if (incomingFromStore.length > 0) {
      const first = incomingFromStore[0];
      doNow = {
        title: `Accept ${incomingFromStore.length} meat batch${incomingFromStore.length > 1 ? 'es' : ''} from Store`,
        reason: `Store gave you ${formatKg(first.quantityKg)}. Weigh it and tap "Accept meat" so you can start cutting.`,
        buttonLabel: 'Accept meat from Store',
        targetModule: 'processing',
        targetSection: 'accept_from_store',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (rawFloorBatches.length > 0 && runsToday.length === 0) {
      doNow = {
        title: `Cut & pack meat (${rawFloorBatches.length} batch${rawFloorBatches.length > 1 ? 'es' : ''} ready)`,
        reason: 'You have meat on the Production floor. Record what you used and the cuts you packed.',
        buttonLabel: 'Cut & pack meat',
        targetModule: 'processing',
        targetSection: 'cut_and_pack',
        urgency: 'urgent',
      };
    } else if (finishedFloorBatches.length > 0) {
      doNow = {
        title: `Send finished meat out (${finishedFloorBatches.length} batch${finishedFloorBatches.length > 1 ? 'es' : ''} ready)`,
        reason: 'Send packed cuts to Butcheries, Customer Orders, or back to Store cold rooms.',
        buttonLabel: 'Send meat out',
        targetModule: 'processing',
        targetSection: 'send_out',
        urgency: 'normal',
      };
    } else if (prodFloorBatches.length > 0) {
      doNow = {
        title: 'Cut & pack remaining meat on the floor',
        reason: `${prodFloorBatches.length} batch(es) are still on the Production floor.`,
        buttonLabel: 'Cut & pack meat',
        targetModule: 'processing',
        targetSection: 'cut_and_pack',
        urgency: 'normal',
      };
    } else if (!hasHandoverToday) {
      doNow = {
        title: 'Production floor is clear for now',
        reason: 'Wait for Store to issue more meat, or tap "Finish my day" when your shift ends.',
        buttonLabel: 'Finish my day',
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        urgency: 'done',
      };
    } else {
      doNow = {
        title: 'Your day in Production is finished!',
        reason: 'Your End-of-Day summary was sent to the Manager.',
        buttonLabel: 'View Production floor',
        targetModule: 'processing',
        targetSection: 'floor_stock',
        urgency: 'done',
      };
    }

    const checklist: ChecklistTask[] = [
      {
        id: 'prod_accept_store',
        label: 'Accept meat sent from Store',
        detail:
          incomingFromStore.length === 0
            ? 'No meat waiting from Store right now'
            : `${incomingFromStore.length} batch waiting for you to confirm`,
        done: incomingFromStore.length === 0,
        targetModule: 'processing',
        targetSection: 'accept_from_store',
        actionLabel: 'Accept meat',
      },
      {
        id: 'prod_cut_pack',
        label: 'Cut & pack meat (record used & produced)',
        detail:
          runsToday.length > 0
            ? `${runsToday.length} cutting log${runsToday.length === 1 ? '' : 's'} recorded today`
            : prodFloorBatches.length === 0
              ? 'Waiting for meat from Store first'
              : 'Record what you cut and packed today',
        done: runsToday.length > 0 || prodFloorBatches.length === 0,
        targetModule: 'processing',
        targetSection: 'cut_and_pack',
        actionLabel: 'Cut & pack',
      },
      {
        id: 'prod_send_out',
        label: 'Send finished meat to Butcheries, Orders, or Store',
        detail:
          sentOutToday.length > 0
            ? `${sentOutToday.length} transfer${sentOutToday.length === 1 ? '' : 's'} sent out today`
            : finishedFloorBatches.length === 0
              ? 'No finished cuts waiting to send'
              : `${finishedFloorBatches.length} finished batch waiting to send out`,
        done: finishedFloorBatches.length === 0 && (sentOutToday.length > 0 || prodFloorBatches.length === 0),
        targetModule: 'processing',
        targetSection: 'send_out',
        actionLabel: 'Send meat out',
      },
      {
        id: 'prod_finish_day',
        label: 'Send End-of-Day summary to Manager',
        detail: hasHandoverToday ? 'Sent to Manager today' : 'Tap "Finish my day" before you leave',
        done: hasHandoverToday,
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        actionLabel: 'Finish my day',
      },
    ];

    const waiting: WaitingItem[] = [];
    for (const req of (input.productionRequests ?? []).filter(
      (r) =>
        r.status === 'PENDING_STORE_REVIEW' ||
        r.status === 'SENT_BACK_TO_PRODUCTION' ||
        r.status === 'APPROVED' ||
        r.status === 'PARTIALLY_FULFILLED'
    )) {
      const prodName = input.products.find((p) => p.id === req.productId)?.name ?? 'Meat';
      waiting.push({
        id: `prod-sreq-${req.id}`,
        title: `Stock Request ${req.requestCode} — ${formatKg(req.requestedKg)} ${prodName}`,
        waitingOn:
          req.status === 'SENT_BACK_TO_PRODUCTION'
            ? 'Production (Fix & Re-send)'
            : req.status === 'PENDING_STORE_REVIEW'
              ? 'Store Approval'
              : 'Store Issue',
        message:
          req.status === 'SENT_BACK_TO_PRODUCTION'
            ? `Store sent this back: "${req.rejectionReason ?? 'Please adjust quantity or note'}".`
            : req.status === 'PENDING_STORE_REVIEW'
              ? 'Sent to Store. Please wait for Store to check cold-room stock and approve.'
              : `Store approved ${formatKg(req.approvedKg ?? req.requestedKg)}. Waiting for Store to issue the meat.`,
        waitedText: formatWaitDuration(req.updatedAt ?? req.createdAt, nowMs),
        tone: req.status === 'SENT_BACK_TO_PRODUCTION' ? 'danger' : 'warning',
        targetModule: 'processing',
        targetSection: 'prod_requests',
        referenceId: req.id,
      });
    }
    for (const mov of waitingStoreToAccept) {
      const prodName = input.products.find((p) => p.id === mov.productId)?.name ?? 'Meat';
      waiting.push({
        id: `prod-ret-${mov.id}`,
        title: `${formatKg(mov.quantityKg)} ${prodName} returned to Store (${mov.movementCode})`,
        waitingOn: 'Store',
        message: 'Sent to Store. Please wait for Store to check it into a cold room.',
        waitedText: formatWaitDuration(mov.createdAt, nowMs),
        tone: 'info',
        targetModule: 'processing',
        targetSection: 'floor_stock',
      });
    }
    if (incomingFromStore.length === 0 && prodFloorBatches.length === 0) {
      waiting.push({
        id: 'prod-wait-store',
        title: 'Waiting for meat from Store',
        waitingOn: 'Store',
        message: 'Production floor has no meat right now. Store needs to give meat to Production first.',
        waitedText: 'Now',
        tone: 'info',
      });
    }

    const carryToTomorrow: string[] = [];
    if (incomingFromStore.length > 0) {
      carryToTomorrow.push(`${incomingFromStore.length} Store meat batch waiting to be accepted`);
    }
    if (finishedFloorBatches.length > 0) {
      carryToTomorrow.push(`${finishedFloorBatches.length} finished batch still on Production floor`);
    }
    if (waitingStoreToAccept.length > 0) {
      carryToTomorrow.push(`${waitingStoreToAccept.length} return waiting for Store check-in`);
    }

    const doneCount = checklist.filter((c) => c.done).length;
    return {
      greeting,
      todayLabel,
      todayKey,
      rolePlainTitle: 'Production & Cutting Floor',
      doNow,
      checklist,
      doneCount,
      totalCount: checklist.length,
      waiting,
      endOfDay: {
        submitText: 'Send your daily cutting & handover summary before leaving.',
        handTo: 'Manager (Operations)',
        carryToTomorrow,
        isSubmittedToday: hasHandoverToday,
        submittedAt: input.todayHandover?.submittedAt,
      },
    };
  }

  // =========================================================================
  // ROLE 3: PROCUREMENT (SINGLE SOURCE OF TRUTH SELECTORS)
  // =========================================================================
  if (input.role === 'procurement') {
    const pendingReqs = getRequisitionsWaitingProcurement(input.stockRequisitions);
    const approvedReqs = getRequisitionsApprovedForLpo(input.stockRequisitions);
    const sentBackPos = getLposSentBackToProcurement(input.purchaseOrders);
    const pendingPos = input.purchaseOrders.filter((po) => {
      const wf = resolveLpoStatus(po);
      return (
        wf === 'PENDING_FINANCE_APPROVAL' ||
        wf === 'PENDING_MANAGER_APPROVAL' ||
        wf === 'PENDING_DIRECTOR_APPROVAL' ||
        wf === 'PENDING_FINANCE_RELEASE'
      );
    });
    const approvedNotSentPos = getLposReadyToSendSupplier(input.purchaseOrders);
    const grnPoIds = new Set(input.grns.map((g) => g.poId));
    const nonGrnInvoices = input.supplierInvoices.filter((inv) => !grnPoIds.has(inv.poId));
    const sentBackInvoices = getInvoicesSentBackToProcurement(nonGrnInvoices);
    const pendingInvoices = getInvoicesWaitingFinanceApproval(nonGrnInvoices);
    const approvedUnpaidInvoices = getInvoicesReadyToPay(nonGrnInvoices);
    const posNeedingInvoice = getLposReadyForInvoiceUpload(
      input.purchaseOrders,
      input.grns,
      input.supplierInvoices
    );
    const grnsWaitingProcCheck = getGrnsWaitingProcurement(input.grns);
    const returnedGrnsToStore = getGrnsReturnedToStore(input.grns);
    const grnsWaitingFinanceVoucher = getGrnsApprovedForVoucher(
      input.grns,
      input.paymentVouchers ?? []
    );
    const vouchersWaitingAdmin = getVouchersPendingAdmin(input.paymentVouchers ?? []);
    const vouchersWaitingPay = getVouchersReadyToPay(input.paymentVouchers ?? []);

    let doNow: DoNowTask;
    if (grnsWaitingProcCheck.length > 0) {
      const first = grnsWaitingProcCheck[0];
      const linkedPo = input.purchaseOrders.find((p) => p.id === first.poId);
      doNow = {
        title: `GRN ${first.grnNumber} — Review & Send to Finance (${grnsWaitingProcCheck.length} waiting)`,
        reason: `Store sent GRN ${first.grnNumber} (${formatKg(first.acceptedKg ?? first.totalWeightKg)} accepted${linkedPo ? ` · Linked LPO ${linkedPo.poNumber}` : ''}). Match GRN vs LPO & Supplier Invoice, then forward to Finance (or return to Store with a reason).`,
        buttonLabel: 'Open GRN Review',
        targetModule: 'purchases',
        targetSection: 'grn_flow',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (sentBackPos.length > 0) {
      const first = sentBackPos[0];
      doNow = {
        title: `Fix Supplier Order ${first.poNumber} and send to Finance again`,
        reason: `${rolePlainLabel(first.sentBackByRole)} sent it back: "${first.rejectionReason ?? 'Check items or cost'}". Fix it and resubmit from Finance (Step 4).`,
        buttonLabel: 'Fix & send order again',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (sentBackInvoices.length > 0) {
      const first = sentBackInvoices[0];
      doNow = {
        title: `Fix Supplier Bill ${first.supplierInvoiceRef} and send again`,
        reason: `Finance sent it back: "${first.rejectionReason ?? 'Check bill details'}". Fix and resend to Finance.`,
        buttonLabel: 'Fix & send bill again',
        targetModule: 'purchases',
        targetSection: 'invoices_list',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (pendingReqs.length > 0) {
      const first = pendingReqs[0];
      doNow = {
        title: `Review Store Request ${first.reqNumber} (${pendingReqs.length} waiting)`,
        reason: `Store asked to buy stock ("${first.title}") ${formatWaitDuration(first.submittedAt ?? first.createdAt, nowMs)} ago. Approve, send back, or reject.`,
        buttonLabel: 'Review Store request',
        targetModule: 'purchases',
        targetSection: 'store_requests',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (approvedNotSentPos.length > 0) {
      const first = approvedNotSentPos[0];
      doNow = {
        title: `Print & Send Released LPO ${first.poNumber} to Supplier`,
        reason: 'Finance, Manager, and Director all approved and Finance released this LPO! Print it and send it to the supplier.',
        buttonLabel: 'Print & send to supplier',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (approvedReqs.length > 0) {
      const first = approvedReqs[0];
      doNow = {
        title: `Make LPO for Approved Request ${first.reqNumber}`,
        reason: `"${first.title}" is approved. Create the LPO and send it to Finance for funds check (Step 4).`,
        buttonLabel: 'Make supplier order',
        targetModule: 'purchases',
        targetSection: 'make_po',
        referenceId: first.id,
        urgency: 'normal',
      };
    } else if (posNeedingInvoice.length > 0) {
      const first = posNeedingInvoice[0];
      doNow = {
        title: `Upload Supplier Bill for Received LPO ${first.poNumber}`,
        reason: 'Store received the meat. Upload the supplier bill and send it to Finance for payment.',
        buttonLabel: 'Upload supplier bill',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: first.id,
        urgency: 'normal',
      };
    } else if (!hasHandoverToday) {
      doNow = {
        title: 'All buying jobs are up to date',
        reason: 'Check orders moving through approvals, or tap "Finish my day" before you leave.',
        buttonLabel: 'Finish my day',
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        urgency: 'done',
      };
    } else {
      doNow = {
        title: 'Your day in Buying is finished!',
        reason: 'Your End-of-Day summary was sent to your Manager.',
        buttonLabel: 'View supplier orders',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        urgency: 'done',
      };
    }

    const checklist: ChecklistTask[] = [
      {
        id: 'proc_review_grns',
        label: 'Review incoming Store GRNs & send to Finance',
        detail:
          grnsWaitingProcCheck.length === 0
            ? 'All incoming Store GRNs reviewed'
            : `${grnsWaitingProcCheck.length} GRN (${grnsWaitingProcCheck.map((g) => g.grnNumber).join(', ')}) waiting your 3-way check`,
        done: grnsWaitingProcCheck.length === 0,
        targetModule: 'purchases',
        targetSection: 'grn_flow',
        actionLabel: 'Open GRNs',
      },
      {
        id: 'proc_review_reqs',
        label: 'Review waiting Store Requests to buy (Step 2)',
        detail:
          pendingReqs.length === 0
            ? 'All Store requests reviewed'
            : `${pendingReqs.length} Store request waiting for you`,
        done: pendingReqs.length === 0,
        targetModule: 'purchases',
        targetSection: 'store_requests',
        actionLabel: 'Review requests',
      },
      {
        id: 'proc_make_po',
        label: 'Turn approved Requests into LPOs (Step 3)',
        detail:
          approvedReqs.length === 0 && sentBackPos.length === 0
            ? 'No approved request or sent-back LPO waiting'
            : sentBackPos.length > 0
              ? `${sentBackPos.length} sent-back LPO needs fixing`
              : `${approvedReqs.length} approved request ready for LPO`,
        done: approvedReqs.length === 0 && sentBackPos.length === 0,
        targetModule: 'purchases',
        targetSection: 'orders_list',
        actionLabel: 'Open orders',
      },
      {
        id: 'proc_send_supplier',
        label: 'Print & send Finance-released LPOs to suppliers (Step 8)',
        detail:
          approvedNotSentPos.length === 0
            ? 'All released LPOs sent to suppliers'
            : `${approvedNotSentPos.length} released LPO ready to send`,
        done: approvedNotSentPos.length === 0,
        targetModule: 'purchases',
        targetSection: 'orders_list',
        actionLabel: 'Send to supplier',
      },
      {
        id: 'proc_finish_day',
        label: 'Send End-of-Day summary to Manager',
        detail: hasHandoverToday ? 'Sent to Manager today' : 'Tap "Finish my day" before you leave',
        done: hasHandoverToday,
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        actionLabel: 'Finish my day',
      },
    ];

    const waiting: WaitingItem[] = [];
    for (const po of pendingPos) {
      const wf = resolveLpoStatus(po);
      const waitingOnRole =
        wf === 'PENDING_FINANCE_APPROVAL'
          ? 'Finance (Step 4 Funds Check)'
          : wf === 'PENDING_MANAGER_APPROVAL'
            ? 'Manager (Step 5)'
            : wf === 'PENDING_DIRECTOR_APPROVAL'
              ? 'Director (Step 6)'
              : 'Finance Release (Step 7)';
      waiting.push({
        id: `po-wait-${po.id}`,
        title: `LPO ${po.poNumber} (${formatKes(po.totalKes)})`,
        waitingOn: waitingOnRole,
        message: `${LPO_PLAIN_LABELS[wf]}. Please wait — you will be notified automatically.`,
        waitedText: formatWaitDuration(po.reviewedAt ?? po.submittedAt ?? po.createdAt, nowMs),
        tone: 'warning',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: po.id,
      });
    }
    for (const g of returnedGrnsToStore) {
      waiting.push({
        id: `grn-ret-${g.id}`,
        title: `GRN ${g.grnNumber} (Returned to Store)`,
        waitingOn: 'Store Manager',
        message: `Returned to Store: "${g.procurementReturnReason ?? 'Fix details and resend'}".`,
        waitedText: formatWaitDuration(g.procurementCheckedAt ?? g.receivedAt, nowMs),
        tone: 'warning',
        targetModule: 'purchases',
        targetSection: 'grn_flow',
        referenceId: g.id,
      });
    }
    for (const g of grnsWaitingFinanceVoucher) {
      waiting.push({
        id: `grn-fin-pv-${g.id}`,
        title: `GRN ${g.grnNumber} (${formatKes(g.totalValueKes)})`,
        waitingOn: 'Finance (Create Payment Voucher)',
        message: '3-way checked. Waiting for Finance to prepare a Payment Voucher for Admin approval.',
        waitedText: formatWaitDuration(g.procurementCheckedAt ?? g.receivedAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'grn_flow',
        referenceId: g.id,
      });
    }
    for (const v of vouchersWaitingAdmin) {
      waiting.push({
        id: `pv-adm-${v.id}`,
        title: `Payment Voucher ${v.voucherNumber} (${formatKes(v.amountKes)})`,
        waitingOn: 'Admin / Director',
        message: 'Finance prepared the Payment Voucher. Waiting for Admin approval before printing & payment.',
        waitedText: formatWaitDuration(v.preparedAt, nowMs),
        tone: 'warning',
        targetModule: 'purchases',
        targetSection: 'vouchers_pending',
        referenceId: v.id,
      });
    }
    for (const v of vouchersWaitingPay) {
      waiting.push({
        id: `pv-pay-${v.id}`,
        title: `Approved Voucher ${v.voucherNumber} (${formatKes(v.amountKes)})`,
        waitingOn: 'Finance (Print, Stamp & Pay)',
        message: 'Approved by Admin! Waiting for Finance to print, stamp, and record external payment.',
        waitedText: formatWaitDuration(v.approvedAt ?? v.preparedAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'vouchers_pay',
        referenceId: v.id,
      });
    }
    for (const inv of pendingInvoices) {
      waiting.push({
        id: `inv-wait-${inv.id}`,
        title: `Supplier Bill ${inv.supplierInvoiceRef} (${formatKes(inv.amountKes)})`,
        waitingOn: 'Finance',
        message: 'Sent to Finance. Please wait. You will be told when payment is approved.',
        waitedText: formatWaitDuration(inv.submittedAt ?? inv.createdAt, nowMs),
        tone: 'warning',
        targetModule: 'purchases',
        targetSection: 'invoices_list',
        referenceId: inv.id,
      });
    }
    for (const inv of approvedUnpaidInvoices) {
      waiting.push({
        id: `inv-pay-${inv.id}`,
        title: `Approved Bill ${inv.supplierInvoiceRef} (${formatKes(inv.amountKes)})`,
        waitingOn: 'Finance',
        message: 'Approved! Waiting for Finance to send the money to the supplier.',
        waitedText: formatWaitDuration(inv.reviewedAt ?? inv.createdAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'invoices_list',
        referenceId: inv.id,
      });
    }

    const carryToTomorrow: string[] = [];
    if (grnsWaitingProcCheck.length > 0) carryToTomorrow.push(`${grnsWaitingProcCheck.length} GRN waiting Procurement review`);
    if (pendingReqs.length > 0) carryToTomorrow.push(`${pendingReqs.length} Store request waiting review`);
    if (pendingPos.length > 0) carryToTomorrow.push(`${pendingPos.length} LPO moving through approvals`);
    if (approvedNotSentPos.length > 0) carryToTomorrow.push(`${approvedNotSentPos.length} released LPO to send to supplier`);

    const doneCount = checklist.filter((c) => c.done).length;
    return {
      greeting,
      todayLabel,
      todayKey,
      rolePlainTitle: 'Buying & Suppliers',
      doNow,
      checklist,
      doneCount,
      totalCount: checklist.length,
      waiting,
      endOfDay: {
        submitText: 'Send your Buying summary to the Manager before you leave.',
        handTo: 'Manager',
        carryToTomorrow,
        isSubmittedToday: hasHandoverToday,
        submittedAt: input.todayHandover?.submittedAt,
      },
    };
  }

  // =========================================================================
  // ROLE 4: FINANCE & ACCOUNTS (STEP 4 FUNDS CHECK + STEP 7 RELEASE + BILLS)
  // =========================================================================
  if (input.role === 'finance') {
    const step4Pos = getLposWaitingFinanceApproval(input.purchaseOrders);
    const step7ReleasePos = getLposWaitingFinanceRelease(input.purchaseOrders);
    const grnsNeedingVoucher = getGrnsApprovedForVoucher(input.grns, input.paymentVouchers ?? []);
    const vouchersReadyPay = getVouchersReadyToPay(input.paymentVouchers ?? []);
    const vouchersPendingAdmin = getVouchersPendingAdmin(input.paymentVouchers ?? []);
    const grnPoIds = new Set(input.grns.map((g) => g.poId));
    const nonGrnInvoices = input.supplierInvoices.filter((inv) => !grnPoIds.has(inv.poId));
    const pendingInvoices = getInvoicesWaitingFinanceApproval(nonGrnInvoices);
    const approvedUnpaidInvoices = getInvoicesReadyToPay(nonGrnInvoices);
    const pendingCash = input.cashTransactions.filter((c) => c.status === 'pending');
    const pendingDailySales = input.butcheryDailySales.filter((s) => s.status === 'pending');
    const pendingGeneralApprovals = input.approvals.filter(
      (a) => a.status === 'pending' && a.requiredRole === 'finance' && a.type !== 'po_over_250k'
    );
    const overdueCustomers = input.customers.filter(
      (c) => c.overdueDays > 30 && c.currentBalance > 0
    );

    let doNow: DoNowTask;
    if (step7ReleasePos.length > 0) {
      const first = step7ReleasePos[0];
      doNow = {
        title: `Step 7: Release Director-Approved LPO ${first.poNumber} to Procurement`,
        reason: `Director signed off on ${first.poNumber} (${formatKes(first.totalKes)}). Release it back to Procurement so they can print and send to the supplier.`,
        buttonLabel: 'Release LPO to Procurement',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (step4Pos.length > 0) {
      const first = step4Pos[0];
      doNow = {
        title: `Step 4: Check Funds & Approve LPO ${first.poNumber} (${formatKes(first.totalKes)})`,
        reason: `Waiting ${formatWaitDuration(first.submittedAt ?? first.createdAt, nowMs)}. Confirm available cash in accounts before sending to Manager.`,
        buttonLabel: 'Check funds & review LPO',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (grnsNeedingVoucher.length > 0) {
      const first = grnsNeedingVoucher[0];
      doNow = {
        title: `Create Payment Voucher for GRN ${first.grnNumber} (${formatKes(first.totalValueKes)})`,
        reason: 'Procurement reviewed this GRN (LPO vs GRN vs Invoice). Prepare Payment Voucher for accepted goods and send to Admin.',
        buttonLabel: 'Prepare Payment Voucher',
        targetModule: 'purchases',
        targetSection: 'grn_flow',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (vouchersReadyPay.length > 0) {
      const first = vouchersReadyPay[0];
      doNow = {
        title: `Print A4 Voucher ${first.voucherNumber} & Pay (${formatKes(first.amountKes)})`,
        reason: 'Admin approved this Payment Voucher. Print/stamp it, pay outside the system, and record reference.',
        buttonLabel: 'Print & Record Paid',
        targetModule: 'purchases',
        targetSection: 'vouchers_pay',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (pendingInvoices.length > 0) {
      const first = pendingInvoices[0];
      doNow = {
        title: `Approve Supplier Bill ${first.supplierInvoiceRef} (${formatKes(first.amountKes)})`,
        reason: `Waiting ${formatWaitDuration(first.submittedAt ?? first.createdAt, nowMs)}. Approve, send back, or reject.`,
        buttonLabel: 'Review supplier bill',
        targetModule: 'purchases',
        targetSection: 'invoices_list',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (approvedUnpaidInvoices.length > 0) {
      const first = approvedUnpaidInvoices[0];
      doNow = {
        title: `Pay Approved Supplier Bill ${first.supplierInvoiceRef} (${formatKes(first.amountKes)})`,
        reason: 'This supplier bill is already approved. Pick a cash or bank account to pay it.',
        buttonLabel: 'Pay supplier bill',
        targetModule: 'purchases',
        targetSection: 'invoices_list',
        referenceId: first.id,
        urgency: 'normal',
      };
    } else if (pendingCash.length > 0 || pendingDailySales.length > 0) {
      const totalItems = pendingCash.length + pendingDailySales.length;
      doNow = {
        title: `Approve ${totalItems} Cashier entry${totalItems > 1 ? 'ies' : ''} (Money / Daily Sales)`,
        reason: 'Cashier sent Money In/Out or Daily Sales sheets. Review and approve or send back.',
        buttonLabel: 'Review Cashier entries',
        targetModule: 'reports',
        targetSection: 'approvals_section',
        urgency: 'urgent',
      };
    } else if (pendingGeneralApprovals.length > 0) {
      const first = pendingGeneralApprovals[0];
      doNow = {
        title: `Review: ${first.title}`,
        reason: `Waiting ${formatWaitDuration(first.requestedAt, nowMs)}. Approve or reject below.`,
        buttonLabel: 'Open Approvals Inbox',
        targetModule: 'dashboard',
        targetSection: 'approvals_inbox',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (overdueCustomers.length > 0) {
      doNow = {
        title: `Follow up ${overdueCustomers.length} overdue customer${overdueCustomers.length > 1 ? 's' : ''}`,
        reason: 'Send a WhatsApp or PDF payment reminder to clients over 30 days overdue.',
        buttonLabel: 'View overdue clients',
        targetModule: 'customers',
        targetSection: 'overdue',
        urgency: 'normal',
      };
    } else if (!hasHandoverToday) {
      doNow = {
        title: 'All Finance approvals are cleared!',
        reason: 'Check your daily cash flow or tap "Finish my day" when your shift ends.',
        buttonLabel: 'Finish my day',
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        urgency: 'done',
      };
    } else {
      doNow = {
        title: 'Your day in Finance is finished!',
        reason: 'Your End-of-Day summary was sent to Manager & Director.',
        buttonLabel: 'View Money & Reports',
        targetModule: 'reports',
        targetSection: 'reports_top',
        urgency: 'done',
      };
    }

    const checklist: ChecklistTask[] = [
      {
        id: 'fin_po_approvals',
        label: 'Check funds & approve LPOs (Step 4)',
        detail:
          step4Pos.length === 0
            ? 'No LPO waiting for Finance funds check'
            : `${step4Pos.length} LPO waiting for funds check`,
        done: step4Pos.length === 0,
        targetModule: 'purchases',
        targetSection: 'orders_list',
        actionLabel: 'Review LPOs',
      },
      {
        id: 'fin_po_release',
        label: 'Release Director-approved LPOs to Procurement (Step 7)',
        detail:
          step7ReleasePos.length === 0
            ? 'No Director-approved LPO waiting release'
            : `${step7ReleasePos.length} Director-approved LPO ready to release`,
        done: step7ReleasePos.length === 0,
        targetModule: 'purchases',
        targetSection: 'orders_list',
        actionLabel: 'Release LPOs',
      },
      {
        id: 'fin_bill_approvals',
        label: 'Prepare & pay GRN Payment Vouchers',
        detail:
          grnsNeedingVoucher.length === 0 && vouchersReadyPay.length === 0 && pendingInvoices.length === 0 && approvedUnpaidInvoices.length === 0
            ? 'All GRN vouchers & supplier bills handled'
            : `${grnsNeedingVoucher.length} GRN ready for voucher · ${vouchersReadyPay.length} approved to pay`,
        done:
          grnsNeedingVoucher.length === 0 &&
          vouchersReadyPay.length === 0 &&
          pendingInvoices.length === 0 &&
          approvedUnpaidInvoices.length === 0,
        targetModule: 'purchases',
        targetSection:
          vouchersReadyPay.length > 0 && grnsNeedingVoucher.length === 0
            ? 'vouchers_pay'
            : grnsNeedingVoucher.length > 0
              ? 'grn_flow'
              : 'invoices_list',
        actionLabel: 'Open Vouchers',
      },
      {
        id: 'fin_cashier_approvals',
        label: 'Approve Cashier Money In/Out & Daily Sales',
        detail:
          pendingCash.length === 0 && pendingDailySales.length === 0
            ? 'All Cashier entries handled'
            : `${pendingCash.length + pendingDailySales.length} Cashier entry waiting`,
        done: pendingCash.length === 0 && pendingDailySales.length === 0,
        targetModule: 'reports',
        targetSection: 'approvals_section',
        actionLabel: 'Review entries',
      },
      {
        id: 'fin_other_approvals',
        label: 'Decide Credit Overrides & Wastage (>15 kg)',
        detail:
          pendingGeneralApprovals.length === 0
            ? 'No credit or wastage requests waiting'
            : `${pendingGeneralApprovals.length} request waiting`,
        done: pendingGeneralApprovals.length === 0,
        targetModule: 'dashboard',
        targetSection: 'approvals_inbox',
        actionLabel: 'Open inbox',
      },
      {
        id: 'fin_finish_day',
        label: 'Send End-of-Day summary to Manager / Director',
        detail: hasHandoverToday ? 'Sent today' : 'Tap "Finish my day" before you leave',
        done: hasHandoverToday,
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        actionLabel: 'Finish my day',
      },
    ];

    const waiting: WaitingItem[] = [];
    for (const v of vouchersPendingAdmin) {
      waiting.push({
        id: `fin-wait-pv-${v.id}`,
        title: `Payment Voucher ${v.voucherNumber} (${formatKes(v.amountKes)})`,
        waitingOn: 'Director / Admin',
        message: 'Voucher sent to Admin for approval before printing and payment.',
        waitedText: formatWaitDuration(v.preparedAt, nowMs),
        tone: 'warning',
        targetModule: 'purchases',
        targetSection: 'vouchers_pending',
        referenceId: v.id,
      });
    }
    for (const po of getLposWaitingManagerApproval(input.purchaseOrders)) {
      waiting.push({
        id: `fin-wait-mgr-${po.id}`,
        title: `LPO ${po.poNumber} (${formatKes(po.totalKes)})`,
        waitingOn: 'Manager (Step 5)',
        message: 'You verified funds. Now waiting for Manager approval before going to Director.',
        waitedText: formatWaitDuration(po.financeApprovedAt ?? po.createdAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: po.id,
      });
    }
    for (const po of getLposWaitingDirectorApproval(input.purchaseOrders)) {
      waiting.push({
        id: `fin-wait-dir-${po.id}`,
        title: `LPO ${po.poNumber} (${formatKes(po.totalKes)})`,
        waitingOn: 'Director (Step 6)',
        message: 'Manager approved. Waiting for Director sign-off before returning to Finance for release.',
        waitedText: formatWaitDuration(po.managerApprovedAt ?? po.createdAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: po.id,
      });
    }
    for (const po of getLposSentBackToProcurement(input.purchaseOrders)) {
      waiting.push({
        id: `fin-sb-po-${po.id}`,
        title: `Sent-back LPO ${po.poNumber}`,
        waitingOn: 'Procurement',
        message: `Sent back to Procurement to fix: "${po.rejectionReason}".`,
        waitedText: formatWaitDuration(po.sentBackAt ?? po.reviewedAt ?? po.createdAt, nowMs),
        tone: 'info',
      });
    }
    for (const c of input.cashTransactions.filter((x) => x.status === 'draft' && Boolean(x.rejectionReason))) {
      waiting.push({
        id: `fin-sb-csh-${c.id}`,
        title: `Sent-back Money Entry ${c.txCode}`,
        waitingOn: 'Cashier',
        message: `Sent back to Cashier to fix: "${c.rejectionReason}".`,
        waitedText: formatWaitDuration(c.reviewedAt ?? c.createdAt, nowMs),
        tone: 'info',
      });
    }

    const carryToTomorrow: string[] = [];
    if (step4Pos.length > 0) carryToTomorrow.push(`${step4Pos.length} LPO still waiting Finance funds check`);
    if (step7ReleasePos.length > 0) carryToTomorrow.push(`${step7ReleasePos.length} Director-approved LPO waiting release`);
    if (pendingInvoices.length > 0) carryToTomorrow.push(`${pendingInvoices.length} supplier bill still waiting approval`);
    if (approvedUnpaidInvoices.length > 0) carryToTomorrow.push(`${approvedUnpaidInvoices.length} approved supplier bill ready to pay`);
    if (pendingCash.length + pendingDailySales.length > 0) {
      carryToTomorrow.push(`${pendingCash.length + pendingDailySales.length} Cashier entry waiting review`);
    }

    const doneCount = checklist.filter((c) => c.done).length;
    return {
      greeting,
      todayLabel,
      todayKey,
      rolePlainTitle: 'Finance & Accounts',
      doNow,
      checklist,
      doneCount,
      totalCount: checklist.length,
      waiting,
      endOfDay: {
        submitText: 'Send your Finance check-out summary before leaving.',
        handTo: 'Director & Manager',
        carryToTomorrow,
        isSubmittedToday: hasHandoverToday,
        submittedAt: input.todayHandover?.submittedAt,
      },
    };
  }

  // =========================================================================
  // ROLE 5: CASHIER
  // =========================================================================
  if (input.role === 'cashier') {
    const sentBackCash = input.cashTransactions.filter(
      (c) => (c.status === 'draft' && Boolean(c.rejectionReason?.trim())) || c.status === 'rejected'
    );
    const sentBackSales = input.butcheryDailySales.filter(
      (s) => (s.status === 'draft' && Boolean(s.rejectionReason?.trim())) || s.status === 'rejected'
    );
    const unmatchedPaybill = input.mpesaC2bInbox.filter((m) => m.status === 'UNMATCHED');
    const pendingCash = input.cashTransactions.filter((c) => c.status === 'pending');
    const pendingSales = input.butcheryDailySales.filter((s) => s.status === 'pending');
    const salesSubmittedToday = input.butcheryDailySales.filter(
      (s) => isSameNairobiDay(s.createdAt, todayKey) || s.saleDate === todayKey
    );
    const paymentsToday = input.payments.filter((p) => isSameNairobiDay(p.recordedAt, todayKey));

    let doNow: DoNowTask;
    if (sentBackCash.length > 0) {
      const first = sentBackCash[0];
      doNow = {
        title: `Fix Money Entry ${first.txCode} and send again`,
        reason: `Finance sent it back: "${first.rejectionReason ?? 'Please check amount and note'}". Fix and send to Finance again.`,
        buttonLabel: 'Fix & send money entry',
        targetModule: 'payments',
        targetSection: 'money_in_out',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (sentBackSales.length > 0) {
      const first = sentBackSales[0];
      doNow = {
        title: `Fix Daily Sales ${first.saleCode} and send again`,
        reason: `Finance sent it back: "${first.rejectionReason ?? 'Please check daily totals'}". Fix and send to Finance again.`,
        buttonLabel: 'Fix & send sales sheet',
        targetModule: 'payments',
        targetSection: 'daily_sales',
        referenceId: first.id,
        urgency: 'urgent',
      };
    } else if (unmatchedPaybill.length > 0) {
      doNow = {
        title: `Match ${unmatchedPaybill.length} M-Pesa Paybill payment${unmatchedPaybill.length > 1 ? 's' : ''}`,
        reason: 'Money arrived on M-Pesa Paybill. Link each slip to the right customer so their balance updates.',
        buttonLabel: 'Match M-Pesa payments',
        targetModule: 'payments',
        targetSection: 'mpesa_inbox',
        urgency: 'urgent',
      };
    } else if (salesSubmittedToday.length === 0) {
      doNow = {
        title: "Take counter sales or submit today's Daily Sales",
        reason: 'Record walk-in payments, or submit your Daily Butchery Sales sheet to Finance when ready.',
        buttonLabel: 'Open Cashier Counter',
        targetModule: 'payments',
        targetSection: 'daily_sales',
        urgency: 'normal',
      };
    } else if (!hasHandoverToday) {
      doNow = {
        title: 'Cashier tasks are up to date',
        reason: 'Tap "Finish my day" before closing your till to send your summary to the Manager.',
        buttonLabel: 'Finish my day',
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        urgency: 'done',
      };
    } else {
      doNow = {
        title: 'Your Cashier shift is finished!',
        reason: 'Your End-of-Day summary was sent to your Manager.',
        buttonLabel: 'Open Cashier & M-Pesa',
        targetModule: 'payments',
        targetSection: 'take_payment',
        urgency: 'done',
      };
    }

    const checklist: ChecklistTask[] = [
      {
        id: 'cash_match_mpesa',
        label: 'Match incoming M-Pesa Paybill payments',
        detail:
          unmatchedPaybill.length === 0
            ? 'All M-Pesa Paybill payments matched'
            : `${unmatchedPaybill.length} M-Pesa slip waiting to be matched`,
        done: unmatchedPaybill.length === 0,
        targetModule: 'payments',
        targetSection: 'mpesa_inbox',
        actionLabel: 'Match M-Pesa',
      },
      {
        id: 'cash_fix_returned',
        label: 'Fix any entries sent back by Finance',
        detail:
          sentBackCash.length + sentBackSales.length === 0
            ? 'Nothing sent back right now'
            : `${sentBackCash.length + sentBackSales.length} sent-back item needs fixing`,
        done: sentBackCash.length + sentBackSales.length === 0,
        targetModule: 'payments',
        targetSection: sentBackCash.length > 0 ? 'money_in_out' : 'daily_sales',
        actionLabel: 'Fix now',
      },
      {
        id: 'cash_daily_sales',
        label: "Submit today's Daily Sales sheet to Finance",
        detail:
          salesSubmittedToday.length > 0
            ? `${salesSubmittedToday.length} sales sheet submitted today`
            : `${paymentsToday.length} receipt recorded today — submit sales sheet before leaving`,
        done: salesSubmittedToday.length > 0,
        targetModule: 'payments',
        targetSection: 'daily_sales',
        actionLabel: 'Submit sales',
      },
      {
        id: 'cash_finish_day',
        label: 'Send End-of-Day summary to Manager',
        detail: hasHandoverToday ? 'Sent to Manager today' : 'Tap "Finish my day" before you leave',
        done: hasHandoverToday,
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        actionLabel: 'Finish my day',
      },
    ];

    const waiting: WaitingItem[] = [];
    for (const c of pendingCash) {
      waiting.push({
        id: `csh-wait-${c.id}`,
        title: `${c.direction === 'IN' ? 'Money In' : 'Money Out'} ${c.txCode} (${formatKes(c.amountKes)})`,
        waitingOn: 'Finance',
        message: 'Sent to Finance. Please wait. You will be told when it is approved.',
        waitedText: formatWaitDuration(c.submittedAt ?? c.createdAt, nowMs),
        tone: 'warning',
        targetModule: 'payments',
        targetSection: 'money_in_out',
        referenceId: c.id,
      });
    }
    for (const s of pendingSales) {
      waiting.push({
        id: `sls-wait-${s.id}`,
        title: `Daily Sales Sheet ${s.saleCode} (${formatKes(s.totalSalesKes)})`,
        waitingOn: 'Finance',
        message: 'Sent to Finance. Please wait. You will be told when it is approved.',
        waitedText: formatWaitDuration(s.submittedAt ?? s.createdAt, nowMs),
        tone: 'warning',
        targetModule: 'payments',
        targetSection: 'daily_sales',
        referenceId: s.id,
      });
    }

    const carryToTomorrow: string[] = [];
    if (unmatchedPaybill.length > 0) carryToTomorrow.push(`${unmatchedPaybill.length} M-Pesa Paybill payment still unmatched`);
    if (pendingCash.length > 0) carryToTomorrow.push(`${pendingCash.length} Money In/Out waiting Finance approval`);
    if (pendingSales.length > 0) carryToTomorrow.push(`${pendingSales.length} Daily Sales sheet waiting Finance approval`);

    const doneCount = checklist.filter((c) => c.done).length;
    return {
      greeting,
      todayLabel,
      todayKey,
      rolePlainTitle: 'Cashier & M-Pesa Counter',
      doNow,
      checklist,
      doneCount,
      totalCount: checklist.length,
      waiting,
      endOfDay: {
        submitText: 'Check your till summary and send it to your Manager before leaving.',
        handTo: 'Manager (Operations)',
        carryToTomorrow,
        isSubmittedToday: hasHandoverToday,
        submittedAt: input.todayHandover?.submittedAt,
      },
    };
  }

  // =========================================================================
  // ROLE 6: BUTCHERY SALESPERSON (GILGIL COUNTER)
  // =========================================================================
  if (input.role === 'butchery_salesperson') {
    const incomingToButchery = input.storeMovements.filter(
      (m) =>
        (m.movementType === 'STORE_TO_BUTCHERY' || m.movementType === 'PRODUCTION_TO_BUTCHERY') &&
        m.status === 'pending'
    );
    const doNow: DoNowTask =
      incomingToButchery.length > 0
        ? {
          title: `Accept ${incomingToButchery.length} meat delivery from Plant`,
          reason: 'Nakuru Plant sent meat to your butchery counter. Weigh it and put it in counter stock.',
          buttonLabel: 'Accept meat delivery',
          targetModule: 'butchery_hub',
          targetSection: 'stock',
          urgency: 'urgent',
        }
        : !hasHandoverToday
          ? {
            title: 'Sell meat at the Gilgil Counter',
            reason: 'Weigh cuts, take Cash / M-Pesa / Credit payment, and print receipts for customers.',
            buttonLabel: 'Sell meat now',
            targetModule: 'butchery_hub',
            targetSection: 'pos',
            urgency: 'normal',
          }
          : {
            title: 'Your Butchery shift is finished!',
            reason: 'Your End-of-Day summary was sent to your Manager.',
            buttonLabel: 'Open Butchery Counter',
            targetModule: 'butchery_hub',
            targetSection: 'pos',
            urgency: 'done',
          };

    const checklist: ChecklistTask[] = [
      {
        id: 'btch_accept_stock',
        label: 'Accept meat delivered from Nakuru Plant',
        detail:
          incomingToButchery.length === 0
            ? 'No Plant delivery waiting right now'
            : `${incomingToButchery.length} meat delivery waiting to be accepted`,
        done: incomingToButchery.length === 0,
        targetModule: 'butchery_hub',
        targetSection: 'stock',
        actionLabel: 'Receive stock',
      },
      {
        id: 'btch_sell_pos',
        label: 'Sell meat at counter & collect Cash / M-Pesa',
        detail: 'Use Counter POS for every customer sale',
        done: hasHandoverToday,
        targetModule: 'butchery_hub',
        targetSection: 'pos',
        actionLabel: 'Open POS',
      },
      {
        id: 'btch_eod_count',
        label: 'Count remaining meat at end of day',
        detail: 'Weigh remaining cuts in the Stock tab before closing',
        done: hasHandoverToday,
        targetModule: 'butchery_hub',
        targetSection: 'stock',
        actionLabel: 'Count stock',
      },
      {
        id: 'btch_finish_day',
        label: 'Send End-of-Day summary to Manager',
        detail: hasHandoverToday ? 'Sent to Manager today' : 'Tap "Finish my day" before you leave',
        done: hasHandoverToday,
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        actionLabel: 'Finish my day',
      },
    ];

    const doneCount = checklist.filter((c) => c.done).length;
    return {
      greeting,
      todayLabel,
      todayKey,
      rolePlainTitle: 'Gilgil Butchery Counter',
      doNow,
      checklist,
      doneCount,
      totalCount: checklist.length,
      waiting: [],
      endOfDay: {
        submitText: 'Send your counter closing summary to the Manager before leaving.',
        handTo: 'Manager (Operations)',
        carryToTomorrow:
          incomingToButchery.length > 0
            ? [`${incomingToButchery.length} Plant meat delivery still waiting`]
            : [],
        isSubmittedToday: hasHandoverToday,
        submittedAt: input.todayHandover?.submittedAt,
      },
    };
  }

  // =========================================================================
  // ROLE 7: MANAGER (OPS — STEP 5 LPO) & ROLE 8: DIRECTOR / CEO (ADMIN — STEP 6 LPO)
  // =========================================================================
  const ordersToWeigh = input.orders.filter(
    (o) => o.status === 'approved' && !o.catchWeightRecordedAt
  );
  const ordersReadyForTruck = input.orders.filter((o) => o.status === 'packing');
  const trucksInTransit = input.deliveries.filter((d) => d.status === 'in_transit');

  const isAdmin = input.role === 'admin';
  const vouchersPendingDirector = isAdmin ? getVouchersPendingAdmin(input.paymentVouchers ?? []) : [];
  const myLposToApprove = isAdmin
    ? getLposWaitingDirectorApproval(input.purchaseOrders)
    : getLposWaitingManagerApproval(input.purchaseOrders);

  const pendingOtherApprovals = input.approvals.filter(
    (a) => a.status === 'pending' && a.type !== 'po_over_250k' && (isAdmin || a.requiredRole === 'ops')
  );

  const handoversWithUnfinished = input.teamHandoversToday.filter(
    (h) => h.unfinishedItems.length > 0
  );

  let doNow: DoNowTask;

  if (vouchersPendingDirector.length > 0) {
    const first = vouchersPendingDirector[0];
    doNow = {
      title: `Approve Payment Voucher ${first.voucherNumber} (${formatKes(first.amountKes)})`,
      reason: `Finance prepared this voucher after Procurement 3-way GRN check. Review and approve (or reject with reason).`,
      buttonLabel: 'Approve Payment Voucher',
      targetModule: 'purchases',
      targetSection: 'vouchers_pending',
      referenceId: first.id,
      urgency: 'urgent',
    };
  } else if (myLposToApprove.length > 0) {
    const first = myLposToApprove[0];
    doNow = {
      title: isAdmin
        ? `Step 6: Director Approval Needed — LPO ${first.poNumber} (${formatKes(first.totalKes)})`
        : `Step 5: Manager Approval Needed — LPO ${first.poNumber} (${formatKes(first.totalKes)})`,
      reason: isAdmin
        ? `Finance verified funds and Manager approved ${first.poNumber}. Review and give final Director approval so Finance can release it to Procurement.`
        : `Finance verified funds for ${first.poNumber}. Review and approve so it moves to the Director (Step 6).`,
      buttonLabel: isAdmin ? 'Give Director approval' : 'Review & approve LPO',
      targetModule: 'purchases',
      targetSection: 'orders_list',
      referenceId: first.id,
      urgency: 'urgent',
    };
  } else if (!isAdmin && ordersToWeigh.length > 0) {
    const first = ordersToWeigh[0];
    doNow = {
      title: `Weigh & pack Order ${first.orderNumber} (${ordersToWeigh.length} waiting)`,
      reason: 'Enter the scale weight so the invoice is final and the order can be loaded onto a truck.',
      buttonLabel: 'Weigh & pack order',
      targetModule: 'orders',
      targetSection: 'weigh_order',
      referenceId: first.id,
      urgency: 'urgent',
    };
  } else if (!isAdmin && ordersReadyForTruck.length > 0) {
    const first = ordersReadyForTruck[0];
    doNow = {
      title: `Send delivery truck for Order ${first.orderNumber} (${ordersReadyForTruck.length} ready)`,
      reason: 'Meat is weighed and packed. Assign a driver and truck to deliver it.',
      buttonLabel: 'Assign delivery truck',
      targetModule: 'deliveries',
      targetSection: 'assign_truck',
      referenceId: first.id,
      urgency: 'urgent',
    };
  } else if (pendingOtherApprovals.length > 0) {
    doNow = {
      title: `${pendingOtherApprovals.length} item${pendingOtherApprovals.length > 1 ? 's' : ''} waiting for approval`,
      reason: 'Review credit overrides, wastage reports, or stock adjustments below.',
      buttonLabel: 'Open Approvals Inbox',
      targetModule: 'dashboard',
      targetSection: 'approvals_inbox',
      urgency: 'urgent',
    };
  } else if (!isAdmin && trucksInTransit.length > 0) {
    doNow = {
      title: `Confirm delivery for ${trucksInTransit.length} truck${trucksInTransit.length > 1 ? 's' : ''} on the road`,
      reason: 'Mark each truck delivered once the buyer signs for the meat.',
      buttonLabel: 'Track trucks',
      targetModule: 'deliveries',
      targetSection: 'confirm_delivery',
      urgency: 'normal',
    };
  } else if (handoversWithUnfinished.length > 0) {
    doNow = {
      title: `Check ${handoversWithUnfinished.length} staff End-of-Day report${handoversWithUnfinished.length > 1 ? 's' : ''} with unfinished work`,
      reason: 'Staff noted why some jobs could not be finished today. Review below.',
      buttonLabel: 'View team reports',
      targetModule: 'dashboard',
      targetSection: 'team_handovers',
      urgency: 'normal',
    };
  } else if (!hasHandoverToday) {
    doNow = {
      title: isAdmin ? 'All Director approvals are clear today' : 'Manager jobs are all clear today',
      reason: 'Review today’s numbers or tap "Finish my day" at the end of your shift.',
      buttonLabel: 'Finish my day',
      targetModule: 'dashboard',
      targetSection: 'finish_day',
      urgency: 'done',
    };
  } else {
    doNow = {
      title: 'Your day is finished!',
      reason: 'Your End-of-Day summary is saved.',
      buttonLabel: isAdmin ? 'View Money & Reports' : 'Check Orders',
      targetModule: isAdmin ? 'reports' : 'orders',
      targetSection: 'top',
      urgency: 'done',
    };
  }

  const checklist: ChecklistTask[] = isAdmin
    ? [
      {
        id: 'adm_payment_vouchers',
        label: 'Approve Payment Vouchers from Finance',
        detail:
          vouchersPendingDirector.length === 0
            ? 'No Payment Voucher waiting Admin approval'
            : `${vouchersPendingDirector.length} Payment Voucher waiting your approval`,
        done: vouchersPendingDirector.length === 0,
        targetModule: 'purchases',
        targetSection: 'vouchers_pending',
        actionLabel: 'Review Vouchers',
      },
      {
        id: 'adm_director_lpos',
        label: 'Give Director approval on LPOs (Step 6)',
        detail:
          myLposToApprove.length === 0
            ? 'No LPO waiting for Director sign-off'
            : `${myLposToApprove.length} Manager-approved LPO waiting for your sign-off`,
        done: myLposToApprove.length === 0,
        targetModule: 'purchases',
        targetSection: 'orders_list',
        actionLabel: 'Review LPOs',
      },
      {
        id: 'adm_other_approvals',
        label: 'Check credit & wastage approvals',
        detail:
          pendingOtherApprovals.length === 0
            ? 'No credit or wastage items waiting'
            : `${pendingOtherApprovals.length} item waiting`,
        done: pendingOtherApprovals.length === 0,
        targetModule: 'dashboard',
        targetSection: 'approvals_inbox',
        actionLabel: 'Open inbox',
      },
      {
        id: 'adm_handovers',
        label: 'Review team End-of-Day reports',
        detail:
          input.teamHandoversToday.length === 0
            ? 'No staff End-of-Day reports sent yet today'
            : `${input.teamHandoversToday.length} staff member${input.teamHandoversToday.length === 1 ? '' : 's'} reported today`,
        done: input.teamHandoversToday.length > 0 && handoversWithUnfinished.length === 0,
        targetModule: 'dashboard',
        targetSection: 'team_handovers',
        actionLabel: 'View reports',
      },
      {
        id: 'adm_pnl',
        label: 'Check company cash & profit',
        detail: 'Review daily sales, cash accounts, and branch margin',
        done: hasHandoverToday,
        targetModule: 'reports',
        targetSection: 'reports_top',
        actionLabel: 'Open reports',
      },
      {
        id: 'adm_finish_day',
        label: 'Record Director End-of-Day sign-off',
        detail: hasHandoverToday ? 'Saved today' : 'Tap "Finish my day" when closing',
        done: hasHandoverToday,
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        actionLabel: 'Finish my day',
      },
    ]
    : [
      {
        id: 'ops_manager_lpos',
        label: 'Approve LPOs checked by Finance (Step 5)',
        detail:
          myLposToApprove.length === 0
            ? 'No LPO waiting for Manager approval'
            : `${myLposToApprove.length} Finance-verified LPO waiting for your approval`,
        done: myLposToApprove.length === 0,
        targetModule: 'purchases',
        targetSection: 'orders_list',
        actionLabel: 'Review LPOs',
      },
      {
        id: 'ops_weigh_orders',
        label: 'Weigh & pack approved customer orders',
        detail:
          ordersToWeigh.length === 0
            ? 'All approved orders weighed'
            : `${ordersToWeigh.length} order waiting for scale weight`,
        done: ordersToWeigh.length === 0,
        targetModule: 'orders',
        targetSection: 'weigh_order',
        actionLabel: 'Weigh orders',
      },
      {
        id: 'ops_dispatch',
        label: 'Assign trucks & confirm deliveries',
        detail:
          ordersReadyForTruck.length === 0 && trucksInTransit.length === 0
            ? 'No trucks waiting right now'
            : `${ordersReadyForTruck.length} to load · ${trucksInTransit.length} on the road`,
        done: ordersReadyForTruck.length === 0 && trucksInTransit.length === 0,
        targetModule: 'deliveries',
        targetSection: 'assign_truck',
        actionLabel: 'Open trucks',
      },
      {
        id: 'ops_team_handovers',
        label: 'Review team End-of-Day reports',
        detail:
          input.teamHandoversToday.length === 0
            ? 'Waiting for staff to tap "Finish my day"'
            : `${input.teamHandoversToday.length} staff report${input.teamHandoversToday.length === 1 ? '' : 's'} received today`,
        done: input.teamHandoversToday.length > 0,
        targetModule: 'dashboard',
        targetSection: 'team_handovers',
        actionLabel: 'Read reports',
      },
      {
        id: 'ops_finish_day',
        label: 'Send Manager End-of-Day summary to Director',
        detail: hasHandoverToday ? 'Sent today' : 'Tap "Finish my day" before you leave',
        done: hasHandoverToday,
        targetModule: 'dashboard',
        targetSection: 'finish_day',
        actionLabel: 'Finish my day',
      },
    ];

  const waiting: WaitingItem[] = [];
  if (isAdmin) {
    for (const po of getLposWaitingFinanceRelease(input.purchaseOrders)) {
      waiting.push({
        id: `dir-wait-rel-${po.id}`,
        title: `LPO ${po.poNumber} (${formatKes(po.totalKes)})`,
        waitingOn: 'Finance Release (Step 7)',
        message: 'Director signed. Waiting for Finance to release it back to Procurement.',
        waitedText: formatWaitDuration(po.directorApprovedAt ?? po.createdAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: po.id,
      });
    }
    for (const po of getLposWaitingFinanceApproval(input.purchaseOrders)) {
      waiting.push({
        id: `dir-wait-fin-${po.id}`,
        title: `LPO ${po.poNumber} (${formatKes(po.totalKes)})`,
        waitingOn: 'Finance (Step 4 Funds Check)',
        message: 'Waiting for Finance funds check and Manager approval before reaching Director.',
        waitedText: formatWaitDuration(po.submittedAt ?? po.createdAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: po.id,
      });
    }
    for (const po of getLposWaitingManagerApproval(input.purchaseOrders)) {
      waiting.push({
        id: `dir-wait-mgr-${po.id}`,
        title: `LPO ${po.poNumber} (${formatKes(po.totalKes)})`,
        waitingOn: 'Manager (Step 5)',
        message: 'Finance verified funds. Waiting for Manager approval before reaching Director.',
        waitedText: formatWaitDuration(po.financeApprovedAt ?? po.createdAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: po.id,
      });
    }
  } else {
    for (const po of getLposWaitingDirectorApproval(input.purchaseOrders)) {
      waiting.push({
        id: `mgr-wait-dir-${po.id}`,
        title: `LPO ${po.poNumber} (${formatKes(po.totalKes)})`,
        waitingOn: 'Director (Step 6)',
        message: 'You approved this LPO. Now waiting for Director final approval.',
        waitedText: formatWaitDuration(po.managerApprovedAt ?? po.createdAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: po.id,
      });
    }
    for (const po of getLposWaitingFinanceApproval(input.purchaseOrders)) {
      waiting.push({
        id: `mgr-wait-fin-${po.id}`,
        title: `LPO ${po.poNumber} (${formatKes(po.totalKes)})`,
        waitingOn: 'Finance (Step 4 Funds Check)',
        message: 'Waiting for Finance funds check before reaching Manager (Step 5).',
        waitedText: formatWaitDuration(po.submittedAt ?? po.createdAt, nowMs),
        tone: 'info',
        targetModule: 'purchases',
        targetSection: 'orders_list',
        referenceId: po.id,
      });
    }
  }

  const carryToTomorrow: string[] = [];
  if (myLposToApprove.length > 0) {
    carryToTomorrow.push(`${myLposToApprove.length} LPO waiting for ${isAdmin ? 'Director' : 'Manager'} approval`);
  }
  if (!isAdmin && ordersToWeigh.length > 0) carryToTomorrow.push(`${ordersToWeigh.length} order still needs weighing`);
  if (!isAdmin && ordersReadyForTruck.length > 0) carryToTomorrow.push(`${ordersReadyForTruck.length} packed order waiting for truck`);

  const doneCount = checklist.filter((c) => c.done).length;
  return {
    greeting,
    todayLabel,
    todayKey,
    rolePlainTitle: isAdmin ? 'Director / CEO' : 'Manager',
    doNow,
    checklist,
    doneCount,
    totalCount: checklist.length,
    waiting,
    endOfDay: {
      submitText: isAdmin
        ? 'Save your daily Director check-out notes.'
        : 'Send your Manager shift summary to the Director.',
      handTo: isAdmin ? 'Management Log' : 'Director / CEO',
      carryToTomorrow,
      isSubmittedToday: hasHandoverToday,
      submittedAt: input.todayHandover?.submittedAt,
    },
  };
}
