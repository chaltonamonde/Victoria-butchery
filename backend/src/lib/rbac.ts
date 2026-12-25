import type { Role } from '@prisma/client';

export interface RoleCapabilities {
  canViewCompanyProfit: boolean;
  canEditFinance: boolean;
  canEditStockAndOrders: boolean;
  canEditPurchases: boolean;
  canApprovePOOver250k: boolean;
  canApproveLpoAndPayment: boolean;
  canApproveCreditOverride: boolean;
  canApproveWastageOver15kg: boolean;
  canManageUsers: boolean;
  canRecordPayments: boolean;
  canManageStore: boolean;
  canReceiveSupplierStock: boolean;
  canManageProduction: boolean;
  canOperateButcheryPos: boolean;
  canViewButcheryAnalytics: boolean;
  canManageButcherySetup: boolean;
}

export const ROLE_CAPABILITIES: Record<Role, RoleCapabilities> = {
  ADMIN: {
    canViewCompanyProfit: true,
    canEditFinance: true,
    canEditStockAndOrders: true,
    canEditPurchases: true,
    canApprovePOOver250k: true,
    canApproveLpoAndPayment: true,
    canApproveCreditOverride: true,
    canApproveWastageOver15kg: true,
    canManageUsers: true,
    canRecordPayments: true,
    canManageStore: true,
    canReceiveSupplierStock: true,
    canManageProduction: true,
    canOperateButcheryPos: true,
    canViewButcheryAnalytics: true,
    canManageButcherySetup: true,
  },
  OPS: {
    canViewCompanyProfit: false,
    canEditFinance: false,
    canEditStockAndOrders: true,
    canEditPurchases: true,
    canApprovePOOver250k: false,
    canApproveLpoAndPayment: true,
    canApproveCreditOverride: false,
    canApproveWastageOver15kg: false,
    canManageUsers: false,
    canRecordPayments: false,
    canManageStore: true,
    canReceiveSupplierStock: true,
    canManageProduction: true,
    canOperateButcheryPos: true,
    canViewButcheryAnalytics: true,
    canManageButcherySetup: true,
  },
  FINANCE: {
    canViewCompanyProfit: true,
    canEditFinance: true,
    canEditStockAndOrders: false,
    canEditPurchases: false,
    canApprovePOOver250k: true,
    canApproveLpoAndPayment: true,
    canApproveCreditOverride: true,
    canApproveWastageOver15kg: true,
    canManageUsers: false,
    canRecordPayments: true,
    canManageStore: false,
    canReceiveSupplierStock: false,
    canManageProduction: false,
    canOperateButcheryPos: false,
    canViewButcheryAnalytics: true,
    canManageButcherySetup: false,
  },
  PROCUREMENT: {
    canViewCompanyProfit: false,
    canEditFinance: false,
    canEditStockAndOrders: false,
    canEditPurchases: true,
    canApprovePOOver250k: false,
    canApproveLpoAndPayment: false,
    canApproveCreditOverride: false,
    canApproveWastageOver15kg: false,
    canManageUsers: false,
    canRecordPayments: false,
    canManageStore: false,
    canReceiveSupplierStock: false,
    canManageProduction: false,
    canOperateButcheryPos: false,
    canViewButcheryAnalytics: false,
    canManageButcherySetup: false,
  },
  CASHIER: {
    canViewCompanyProfit: false,
    canEditFinance: false,
    canEditStockAndOrders: false,
    canEditPurchases: false,
    canApprovePOOver250k: false,
    canApproveLpoAndPayment: false,
    canApproveCreditOverride: false,
    canApproveWastageOver15kg: false,
    canManageUsers: false,
    canRecordPayments: true,
    canManageStore: false,
    canReceiveSupplierStock: false,
    canManageProduction: false,
    canOperateButcheryPos: true,
    canViewButcheryAnalytics: true,
    canManageButcherySetup: false,
  },
  STORE: {
    canViewCompanyProfit: false,
    canEditFinance: false,
    canEditStockAndOrders: true,
    canEditPurchases: false,
    canApprovePOOver250k: false,
    canApproveLpoAndPayment: false,
    canApproveCreditOverride: false,
    canApproveWastageOver15kg: false,
    canManageUsers: false,
    canRecordPayments: false,
    canManageStore: true,
    canReceiveSupplierStock: true,
    canManageProduction: false,
    canOperateButcheryPos: false,
    canViewButcheryAnalytics: false,
    canManageButcherySetup: false,
  },
  PRODUCTION: {
    canViewCompanyProfit: false,
    canEditFinance: false,
    canEditStockAndOrders: false,
    canEditPurchases: false,
    canApprovePOOver250k: false,
    canApproveLpoAndPayment: false,
    canApproveCreditOverride: false,
    canApproveWastageOver15kg: false,
    canManageUsers: false,
    canRecordPayments: false,
    canManageStore: false,
    canReceiveSupplierStock: false,
    canManageProduction: true,
    canOperateButcheryPos: false,
    canViewButcheryAnalytics: false,
    canManageButcherySetup: false,
  },
  BUTCHERY_SALESPERSON: {
    canViewCompanyProfit: false,
    canEditFinance: false,
    canEditStockAndOrders: false,
    canEditPurchases: false,
    canApprovePOOver250k: false,
    canApproveLpoAndPayment: false,
    canApproveCreditOverride: false,
    canApproveWastageOver15kg: false,
    canManageUsers: false,
    canRecordPayments: false,
    canManageStore: false,
    canReceiveSupplierStock: false,
    canManageProduction: false,
    canOperateButcheryPos: true,
    canViewButcheryAnalytics: true,
    canManageButcherySetup: false,
  },
};

export function hasCapability(role: Role, cap: keyof RoleCapabilities): boolean {
  return ROLE_CAPABILITIES[role]?.[cap] ?? false;
}
