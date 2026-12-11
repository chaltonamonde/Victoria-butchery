import type { Role } from '@prisma/client';

export interface RoleCapabilities {
  canViewCompanyProfit: boolean;
  canEditFinance: boolean;
  canEditStockAndOrders: boolean;
  canEditPurchases: boolean;
  canApprovePOOver250k: boolean;
  canApproveCreditOverride: boolean;
  canApproveWastageOver15kg: boolean;
  canManageUsers: boolean;
  canRecordPayments: boolean;
}

export const ROLE_CAPABILITIES: Record<Role, RoleCapabilities> = {
  ADMIN: {
    canViewCompanyProfit: true,
    canEditFinance: true,
    canEditStockAndOrders: true,
    canEditPurchases: true,
    canApprovePOOver250k: true,
    canApproveCreditOverride: true,
    canApproveWastageOver15kg: true,
    canManageUsers: true,
    canRecordPayments: true,
  },
  OPS: {
    canViewCompanyProfit: false,
    canEditFinance: false,
    canEditStockAndOrders: true,
    canEditPurchases: true,
    canApprovePOOver250k: false,
    canApproveCreditOverride: false,
    canApproveWastageOver15kg: false,
    canManageUsers: false,
    canRecordPayments: false,
  },
  FINANCE: {
    canViewCompanyProfit: true,
    canEditFinance: true,
    canEditStockAndOrders: false,
    canEditPurchases: false,
    canApprovePOOver250k: true,
    canApproveCreditOverride: true,
    canApproveWastageOver15kg: true,
    canManageUsers: false,
    canRecordPayments: true,
  },
  PROCUREMENT: {
    canViewCompanyProfit: false,
    canEditFinance: false,
    canEditStockAndOrders: false,
    canEditPurchases: true,
    canApprovePOOver250k: false,
    canApproveCreditOverride: false,
    canApproveWastageOver15kg: false,
    canManageUsers: false,
    canRecordPayments: false,
  },
  CASHIER: {
    canViewCompanyProfit: false,
    canEditFinance: false,
    canEditStockAndOrders: false,
    canEditPurchases: false,
    canApprovePOOver250k: false,
    canApproveCreditOverride: false,
    canApproveWastageOver15kg: false,
    canManageUsers: false,
    canRecordPayments: true,
  },
};

export function hasCapability(role: Role, cap: keyof RoleCapabilities): boolean {
  return ROLE_CAPABILITIES[role]?.[cap] ?? false;
}

