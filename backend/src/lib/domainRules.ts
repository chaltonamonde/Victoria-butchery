import { PaymentMode, TaxCategory } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.js';

export function parseNairobiDateBoundary(
  raw: string,
  boundary: 'start' | 'noon' | 'end' = 'noon'
): Date {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix =
      boundary === 'start'
        ? 'T00:00:00.000+03:00'
        : boundary === 'end'
          ? 'T23:59:59.999+03:00'
          : 'T12:00:00.000+03:00';
    const dt = new Date(`${trimmed}${suffix}`);
    if (Number.isNaN(dt.getTime())) {
      throw new AppError(400, 'INVALID_DATE', 'Enter a valid calendar date.');
    }
    return dt;
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) {
    throw new AppError(400, 'INVALID_DATE', 'Enter a valid ISO-8601 date.');
  }
  return dt;
}

export const strictIsoDateSchema = z
  .string()
  .min(1)
  .refine(
    (raw) => {
      const trimmed = raw.trim();
      const isoPrefix = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(trimmed);
      if (isoPrefix) {
        const y = Number(isoPrefix[1]);
        const m = Number(isoPrefix[2]);
        const d = Number(isoPrefix[3]);
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (
          dt.getUTCFullYear() !== y ||
          dt.getUTCMonth() + 1 !== m ||
          dt.getUTCDate() !== d
        ) {
          return false;
        }
      }
      const parsed = new Date(trimmed);
      return !Number.isNaN(parsed.getTime());
    },
    { message: 'Enter a valid calendar date (YYYY-MM-DD or ISO-8601).' }
  );

export type CreditEvaluation =
  | { status: 'OK'; projectedBalance: number }
  | { status: 'SOFT_BLOCK_OVERRIDE'; projectedBalance: number; reason: string }
  | { status: 'HARD_BLOCK_OVERDUE'; reason: string };

export function evaluateOrderCreditGuard(params: {
  paymentMode: PaymentMode;
  overdueDays: number;
  currentBalanceKes: number;
  creditLimitKes: number;
  orderTotalKes: number;
  hardLockOverdueDays: number;
}): CreditEvaluation {
  const {
    paymentMode,
    overdueDays,
    currentBalanceKes,
    creditLimitKes,
    orderTotalKes,
    hardLockOverdueDays,
  } = params;

  const projectedBalance = Number((currentBalanceKes + orderTotalKes).toFixed(2));

  if (paymentMode !== PaymentMode.CREDIT) {
    return { status: 'OK', projectedBalance: currentBalanceKes };
  }

  if (overdueDays > hardLockOverdueDays && currentBalanceKes > 0) {
    return {
      status: 'HARD_BLOCK_OVERDUE',
      reason: `Customer has invoices ${overdueDays} days overdue (>${hardLockOverdueDays}-day hard block). Settle arrears or use M-Pesa/Cash.`,
    };
  }

  if (projectedBalance > creditLimitKes) {
    const excess = Number((projectedBalance - creditLimitKes).toFixed(2));
    return {
      status: 'SOFT_BLOCK_OVERRIDE',
      projectedBalance,
      reason: `Projected balance (KSh ${projectedBalance.toLocaleString()}) exceeds limit (KSh ${creditLimitKes.toLocaleString()}) by KSh ${excess.toLocaleString()}.`,
    };
  }

  return { status: 'OK', projectedBalance };
}

export interface ProcessingOutputDraft {
  productId: string;
  outputWeightKg: number;
  trayCount: number;
  referencePricePerKg: number;
}

export interface ProcessingAllocationResult {
  totalOutputKg: number;
  shrinkageLossKg: number;
  yieldPercent: number;
  allocatedOutputs: {
    productId: string;
    outputWeightKg: number;
    trayCount: number;
    allocatedCostPerKg: number;
    allocatedTotalKes: number;
  }[];
}

export function calculateProcessingAllocation(params: {
  inputWeightKg: number;
  inputCostTotalKes: number;
  trimWasteKg: number;
  outputs: ProcessingOutputDraft[];
}): ProcessingAllocationResult {
  const { inputWeightKg, inputCostTotalKes, trimWasteKg, outputs } = params;

  if (inputWeightKg <= 0) {
    throw new AppError(400, 'INVALID_INPUT_WEIGHT', 'Raw input weight must be greater than 0 kg.');
  }
  if (outputs.length === 0) {
    throw new AppError(400, 'NO_OUTPUTS', 'Provide at least one output cut line.');
  }

  const totalOutputKg = Number(
    outputs.reduce((sum, o) => sum + o.outputWeightKg, 0).toFixed(3)
  );
  if (totalOutputKg + trimWasteKg > inputWeightKg) {
    throw new AppError(
      400,
      'WEIGHT_EXCEEDS_INPUT',
      `Output cuts (${totalOutputKg} kg) + trim waste (${trimWasteKg} kg) cannot exceed raw input (${inputWeightKg} kg).`
    );
  }

  const shrinkageLossKg = Number(
    Math.max(0, inputWeightKg - totalOutputKg - trimWasteKg).toFixed(3)
  );
  const yieldPercent = Number(((totalOutputKg / inputWeightKg) * 100).toFixed(2));

  const weightedValues = outputs.map((o) => o.outputWeightKg * Math.max(1, o.referencePricePerKg));
  const totalMarketValue = weightedValues.reduce((s, v) => s + v, 0) || 1;

  let runningAllocated = 0;
  const allocatedOutputs = outputs.map((out, idx) => {
    const isLast = idx === outputs.length - 1;
    const allocatedTotalKes = isLast
      ? Number((inputCostTotalKes - runningAllocated).toFixed(2))
      : Math.round((inputCostTotalKes * weightedValues[idx]) / totalMarketValue);
    runningAllocated += allocatedTotalKes;

    const allocatedCostPerKg = Number((allocatedTotalKes / out.outputWeightKg).toFixed(2));
    return {
      productId: out.productId,
      outputWeightKg: out.outputWeightKg,
      trayCount: out.trayCount > 0 ? out.trayCount : Math.max(1, Math.round(out.outputWeightKg)),
      allocatedCostPerKg,
      allocatedTotalKes,
    };
  });

  return {
    totalOutputKg,
    shrinkageLossKg,
    yieldPercent,
    allocatedOutputs,
  };
}

export const COLD_CHAIN_TOLERANCE_C = 2.5;

export function isColdRoomExcursion(
  currentTempC: number,
  targetTempC: number,
  toleranceC = COLD_CHAIN_TOLERANCE_C
): boolean {
  return Math.abs(currentTempC - targetTempC) > toleranceC;
}

export function computeCatchWeightLineTotals(params: {
  orderedWeightKg: number;
  actualWeightKg: number;
  unitWeightKg: number;
  unitPriceKes: number;
  taxCategory: TaxCategory;
}): {
  effectiveQuantity: number;
  weightKg: number;
  lineTotalKes: number;
  vatKes: number;
  weightDeltaKg: number;
} {
  if (params.actualWeightKg <= 0) {
    throw new AppError(400, 'INVALID_CATCH_WEIGHT', 'Actual weighed kg must be positive.');
  }
  const safeUnitKg = Math.max(0.001, params.unitWeightKg);
  const effectiveQuantity = Number((params.actualWeightKg / safeUnitKg).toFixed(3));
  const lineTotalKes = Math.round(effectiveQuantity * params.unitPriceKes);
  const vatKes = params.taxCategory === TaxCategory.VAT_16 ? Math.round(lineTotalKes * 0.16) : 0;
  return {
    effectiveQuantity,
    weightKg: Number(params.actualWeightKg.toFixed(3)),
    lineTotalKes,
    vatKes,
    weightDeltaKg: Number((params.actualWeightKg - params.orderedWeightKg).toFixed(3)),
  };
}

/**
 * Approved policy (Q3): +/-5% cutting/trim variance is permitted freely; if final weighed
 * invoice exceeds customer credit limit AND total weight exceeds ordered baseline by >5%,
 * Finance credit override approval is required before dispatch.
 */
export function requiresCatchWeightCreditOverride(params: {
  paymentMode: PaymentMode;
  currentBalanceKes: number;
  creditLimitKes: number;
  newTotalKes: number;
  orderedBaselineWeightKg: number;
  newTotalWeightKg: number;
  tolerancePct?: number;
}): { required: boolean; projectedBalance: number; reason?: string } {
  const projectedBalance = Number((params.currentBalanceKes + params.newTotalKes).toFixed(2));
  if (params.paymentMode !== PaymentMode.CREDIT) {
    return { required: false, projectedBalance: params.currentBalanceKes };
  }
  if (projectedBalance <= params.creditLimitKes) {
    return { required: false, projectedBalance };
  }
  const tolerance = params.tolerancePct ?? 0.05;
  const maxFreeWeightKg = Number((params.orderedBaselineWeightKg * (1 + tolerance)).toFixed(3));
  if (params.newTotalWeightKg <= maxFreeWeightKg) {
    return { required: false, projectedBalance };
  }
  const excessKes = Number((projectedBalance - params.creditLimitKes).toFixed(2));
  return {
    required: true,
    projectedBalance,
    reason: `Catch-weight total (${params.newTotalWeightKg.toFixed(1)} kg > +5% allowance ${maxFreeWeightKg.toFixed(1)} kg) pushes balance KSh ${projectedBalance.toLocaleString()} over limit KSh ${params.creditLimitKes.toLocaleString()} by KSh ${excessKes.toLocaleString()}.`,
  };
}


