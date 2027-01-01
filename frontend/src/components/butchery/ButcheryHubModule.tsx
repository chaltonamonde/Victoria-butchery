import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Boxes,
  CheckCircle2,
  Edit3,
  KeyRound,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Store,
  Tag,
  Truck,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  victoriaApi,
  type ButcheryLiveBranch,
  type ButcheryLiveProduct,
  type ButcheryOrdersDebtsResponse,
  type ButcheryOverviewResponse,
  type ButcheryPosStateResponse,
  type ButcherySalespersonSummary,
  type CutCostingMethodApi,
  type RetailButcheryStatusApi,
} from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes } from '../../utils/formatters';
import { SCALE_PROTOCOL_OPTIONS } from '../../lib/digitalScale';
import {
  isLikelyNetworkDisconnectError,
  loadLatestOfflineSnapshot,
  saveBranchOfflineSnapshot,
} from '../../lib/butcheryOfflineDb';
import { ButcheryLiveAnalyticsPanel } from './ButcheryLiveAnalyticsPanel';
import { ButcheryLiveOrdersDebtsPanel } from './ButcheryLiveOrdersDebtsPanel';
import { ButcheryLivePosPanel } from './ButcheryLivePosPanel';
import { ButcheryLiveStockPanel } from './ButcheryLiveStockPanel';
import { MyWorkTodayPanel } from '../guided/MyWorkTodayPanel';
import { StepFlowBar, type GuidedStepItem } from '../guided/StepFlowBar';

type HubTab =
  | 'pos'
  | 'stock'
  | 'orders_debts'
  | 'analytics'
  | 'catalog'
  | 'branches'
  | 'salespersons';

const CATEGORY_META: Record<
  ButcheryLiveProduct['category'],
  { label: string; tone: string }
> = {
  BEEF: { label: 'Beef', tone: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  GOAT: { label: 'Goat', tone: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  LAMB: { label: 'Lamb', tone: 'bg-orange-500/15 text-orange-200 border-orange-500/30' },
  MUTTON: { label: 'Mutton', tone: 'bg-purple-500/15 text-purple-200 border-purple-500/30' },
  FISH: { label: 'Fish', tone: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  CHICKEN: { label: 'Chicken', tone: 'bg-yellow-500/15 text-yellow-200 border-yellow-500/30' },
  CAPON: { label: 'Capon', tone: 'bg-lime-500/15 text-lime-200 border-lime-500/30' },
  PORK: { label: 'Pork', tone: 'bg-pink-500/15 text-pink-200 border-pink-500/30' },
  GOAT_LAMB: { label: 'Goat & Lamb', tone: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  SOUP: { label: 'Bone Soup', tone: 'bg-orange-500/15 text-orange-200 border-orange-500/30' },
  VALUE_ADDED: { label: 'Value-Added', tone: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  OTHER: { label: 'Other', tone: 'bg-slate-500/20 text-slate-200 border-slate-400/30' },
};

const UNIT_LABEL: Record<ButcheryLiveProduct['unit'], string> = {
  KG: 'kg',
  PIECE: 'piece',
  CUP: 'cup',
  TRAY: 'tray',
  CARTON: 'carton',
};

const COSTING_LABEL: Record<CutCostingMethodApi, string> = {
  SALES_VALUE_ALLOCATION: 'Carcass Sales-Value Split',
  MANUAL_RECIPE: 'Manual Recipe Cost',
  STANDARD_COST: 'Standard Cost',
};

const STATUS_BADGE: Record<
  RetailButcheryStatusApi,
  { label: string; className: string }
> = {
  ACTIVE: {
    label: 'ACTIVE · LIVE',
    className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  COMING_SOON: {
    label: 'COMING SOON',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  },
  PAUSED: {
    label: 'PAUSED',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  },
  PLANT_ONLY: {
    label: 'CENTRAL PLANT',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  },
};

export function ButcheryHubModule() {
  const {
    role,
    sessionMode,
    pushToast,
    setActiveModule,
    roleMeta,
    storeMovements,
    guidedFocus,
    clearGuidedFocus,
  } = useVictoriaStore();
  const [data, setData] = useState<ButcheryOverviewResponse | null>(null);
  const [posState, setPosState] = useState<ButcheryPosStateResponse | null>(null);
  const [ordersDebts, setOrdersDebts] = useState<ButcheryOrdersDebtsResponse | null>(null);
  const [loading, setLoading] = useState(sessionMode === 'live');
  const [error, setError] = useState<string | null>(null);
  const [browserOffline, setBrowserOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [simulateOffline, setSimulateOffline] = useState(false);
  const isOffline = browserOffline || simulateOffline;
  const [tab, setTab] = useState<HubTab>(role === 'finance' ? 'analytics' : 'pos');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ButcheryLiveProduct['category']>('ALL');

  // Add Product modal state
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<ButcheryLiveProduct['category']>('CHICKEN');
  const [newUnit, setNewUnit] = useState<ButcheryLiveProduct['unit']>('PIECE');
  const [newWeightKg, setNewWeightKg] = useState('1.0');
  const [newRetailPrice, setNewRetailPrice] = useState('');
  const [newStandardCost, setNewStandardCost] = useState('');
  const [newCostingMethod, setNewCostingMethod] =
    useState<CutCostingMethodApi>('MANUAL_RECIPE');
  const [newCarcassId, setNewCarcassId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit Product modal state
  const [editingProduct, setEditingProduct] = useState<ButcheryLiveProduct | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [editRecipeCost, setEditRecipeCost] = useState('');
  const [editCostingMethod, setEditCostingMethod] =
    useState<CutCostingMethodApi>('SALES_VALUE_ALLOCATION');
  const [editAvailable, setEditAvailable] = useState(true);

  // Add Salesperson modal state
  const [showAddSalesperson, setShowAddSalesperson] = useState(false);
  const [spName, setSpName] = useState('');
  const [spEmail, setSpEmail] = useState('');
  const [spPhone, setSpPhone] = useState('+254 7');
  const [spPassword, setSpPassword] = useState('');
  const [spBranchId, setSpBranchId] = useState('');

  // Reset Password modal state
  const [resetTarget, setResetTarget] = useState<ButcherySalespersonSummary | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  // Inactive branches toggle & Add Butchery modal state
  const [showInactiveBranches, setShowInactiveBranches] = useState(false);
  const [showAddBranch, setShowAddBranch] = useState(false);
  const [brCode, setBrCode] = useState('');
  const [brName, setBrName] = useState('');
  const [brCity, setBrCity] = useState('');
  const [brAddress, setBrAddress] = useState('');
  const [brManager, setBrManager] = useState('');
  const [brPhone, setBrPhone] = useState('+254 7');

  useEffect(() => {
    const onOnline = () => setBrowserOffline(false);
    const onOffline = () => setBrowserOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!guidedFocus) return;
    const section = guidedFocus.section;
    if (section !== 'stock' && section !== 'pos' && section !== 'orders_debts') return;
    const timer = window.setTimeout(() => {
      if (section === 'stock') {
        setTab('stock');
      } else if (section === 'pos') {
        setTab('pos');
      } else if (section === 'orders_debts') {
        setTab('orders_debts');
      }
      clearGuidedFocus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [clearGuidedFocus, guidedFocus]);

  const incomingFromPlant = useMemo(
    () =>
      storeMovements.filter(
        (m) =>
          (m.movementType === 'STORE_TO_BUTCHERY' || m.movementType === 'PRODUCTION_TO_BUTCHERY') &&
          m.status === 'pending'
      ),
    [storeMovements]
  );

  const butcherySteps: GuidedStepItem[] = useMemo(
    () => [
      {
        stepNumber: 1,
        title: 'Accept meat from Plant',
        description:
          incomingFromPlant.length > 0
            ? `${incomingFromPlant.length} delivery waiting from Nakuru Plant`
            : 'No Plant delivery waiting right now',
        status: incomingFromPlant.length > 0 ? 'current' : 'done',
        actionLabel: incomingFromPlant.length > 0 ? 'Accept meat' : 'View stock',
        onAction: () => setTab('stock'),
      },
      {
        stepNumber: 2,
        title: 'Sell meat at Counter',
        description: 'Weigh cuts, take Cash, M-Pesa, or Credit and print receipt',
        status: incomingFromPlant.length > 0 ? 'next' : tab === 'pos' ? 'current' : 'next',
        actionLabel: 'Sell meat (POS)',
        onAction: () => setTab('pos'),
      },
      {
        stepNumber: 3,
        title: 'Log trim / waste',
        description: 'Record any bones, fat trim, or spoilt meat so stock stays accurate',
        status: tab === 'stock' && incomingFromPlant.length === 0 ? 'current' : 'next',
        actionLabel: 'Log trim / waste',
        onAction: () => setTab('stock'),
      },
      {
        stepNumber: 4,
        title: 'Count stock at closing',
        description: 'Weigh remaining cuts at closing, then tap "Finish my day"',
        status: 'next',
        actionLabel: 'Closing stock count',
        onAction: () => setTab('stock'),
      },
    ],
    [incomingFromPlant.length, tab]
  );

  const loadOverview = useCallback(async (showSpinner = true) => {
    if (sessionMode !== 'live') {
      setLoading(false);
      return;
    }
    if (showSpinner) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await victoriaApi.fetchButcheryOverview();
      const targetBranchId = res.actorScope.activeBranchId || undefined;
      const [pos, od] = await Promise.all([
        victoriaApi.fetchButcheryPosState(targetBranchId),
        victoriaApi.fetchButcheryOrdersDebts(targetBranchId),
      ]);
      setData(res);
      setPosState(pos);
      setOrdersDebts(od);
      await saveBranchOfflineSnapshot(pos.branch.id, res, pos);
      const activeBr = res.branches.find((b) => b.retailStatus === 'ACTIVE');
      if (activeBr) {
        setSpBranchId((prev) =>
          res.branches.some((b) => b.id === prev && b.retailStatus === 'ACTIVE') ? prev : activeBr.id
        );
      }
    } catch (err) {
      if (isOffline || isLikelyNetworkDisconnectError(err)) {
        const cached = await loadLatestOfflineSnapshot();
        if (cached && cached.overview.actorScope.role === roleMeta.id.toUpperCase()) {
          setData(cached.overview);
          setPosState(cached.posState);
          setError(null);
          return;
        }
      }
      setError(err instanceof Error ? err.message : 'Unable to load Gilgil Butchery data.');
    } finally {
      setLoading(false);
    }
  }, [isOffline, roleMeta.id, sessionMode]);

  useEffect(() => {
    if (sessionMode !== 'live') return;
    let cancelled = false;
    victoriaApi
      .fetchButcheryOverview()
      .then(async (res) => {
        const targetBranchId = res.actorScope.activeBranchId || undefined;
        const [pos, od] = await Promise.all([
          victoriaApi.fetchButcheryPosState(targetBranchId),
          victoriaApi.fetchButcheryOrdersDebts(targetBranchId),
        ]);
        if (cancelled) return;
        setData(res);
        setPosState(pos);
        setOrdersDebts(od);
        setError(null);
        void saveBranchOfflineSnapshot(pos.branch.id, res, pos);
        const activeBr = res.branches.find((b) => b.retailStatus === 'ACTIVE');
        if (activeBr) {
          setSpBranchId((prev) =>
            res.branches.some((b) => b.id === prev && b.retailStatus === 'ACTIVE') ? prev : activeBr.id
          );
        }
      })
      .catch(async (err) => {
        if (cancelled) return;
        if (isOffline || isLikelyNetworkDisconnectError(err)) {
          const cached = await loadLatestOfflineSnapshot();
          if (cached && !cancelled && cached.overview.actorScope.role === roleMeta.id.toUpperCase()) {
            setData(cached.overview);
            setPosState(cached.posState);
            setError(null);
            return;
          }
        }
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load Gilgil Butchery data.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOffline, roleMeta.id, sessionMode]);

  const activeBranch: ButcheryLiveBranch | null = useMemo(() => {
    if (!data) return null;
    return (
      data.branches.find((b) => b.id === data.actorScope.activeBranchId) ??
      data.branches.find((b) => b.isMainButchery) ??
      data.branches[0] ??
      null
    );
  }, [data]);

  const filteredProducts = useMemo(() => {
    if (!data) return [];
    if (categoryFilter === 'ALL') return data.products;
    return data.products.filter((p) => p.category === categoryFilter);
  }, [data, categoryFilter]);

  const activeRetailBranches = useMemo(
    () => (data?.branches ?? []).filter((b) => b.retailStatus === 'ACTIVE'),
    [data]
  );

  const openEditProduct = (product: ButcheryLiveProduct) => {
    setEditingProduct(product);
    setEditPrice(product.retailPriceKes != null && product.retailPriceKes > 0 ? String(product.retailPriceKes) : '');
    setEditRecipeCost(
      product.manualRecipeCostKes != null
        ? String(product.manualRecipeCostKes)
        : product.standardCostPerKg != null && product.standardCostPerKg > 0
          ? String(product.standardCostPerKg)
          : ''
    );
    setEditCostingMethod(product.costingMethod);
    setEditAvailable(product.availableInButchery);
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brCode.trim() || !brName.trim() || !brCity.trim() || !brAddress.trim() || !brManager.trim() || !brPhone.trim()) {
      pushToast({
        tone: 'warning',
        title: 'Incomplete butchery details',
        description: 'Fill in code, name, town/city, address, manager name, and phone.',
      });
      return;
    }
    setSubmitting(true);
    try {
      await victoriaApi.createButcheryBranch({
        code: brCode.trim().toUpperCase(),
        name: brName.trim(),
        city: brCity.trim(),
        address: brAddress.trim(),
        managerName: brManager.trim(),
        phone: brPhone.trim(),
        retailStatus: 'ACTIVE',
      });
      pushToast({
        tone: 'success',
        title: 'Butchery added',
        description: `${brName.trim()} (${brCode.trim().toUpperCase()}) is now active.`,
      });
      setShowAddBranch(false);
      setBrCode('');
      setBrName('');
      setBrCity('');
      setBrAddress('');
      setBrManager('');
      setBrPhone('+254 7');
      await loadOverview();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Could not add butchery',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const retailPriceKes = Number(newRetailPrice);
    const standardCostPerKg = Number(newStandardCost);
    const unitWeightKg = Number(newWeightKg);
    if (!newSku.trim() || !newName.trim() || !(retailPriceKes > 0) || !(standardCostPerKg > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Incomplete product details',
        description: 'Enter SKU, product name, positive retail price, and unit cost.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await victoriaApi.createButcheryProduct({
        sku: newSku.trim().toUpperCase(),
        name: newName.trim(),
        category: newCategory,
        unit: newUnit,
        unitWeightKg: unitWeightKg > 0 ? unitWeightKg : 1,
        retailPriceKes,
        standardCostPerKg,
        costingMethod: newCostingMethod,
        manualRecipeCostKes: newCostingMethod === 'MANUAL_RECIPE' ? standardCostPerKg : null,
        carcassSourceProductId:
          newCostingMethod === 'SALES_VALUE_ALLOCATION' && newCarcassId ? newCarcassId : null,
        quickSalePinned: true,
      });
      pushToast({
        tone: 'success',
        title: 'Product added to Gilgil Butchery',
        description: `${newName.trim()} is now live at ${formatKes(retailPriceKes)} / ${UNIT_LABEL[newUnit]}.`,
      });
      setShowAddProduct(false);
      setNewSku('');
      setNewName('');
      setNewRetailPrice('');
      setNewStandardCost('');
      setNewCarcassId('');
      await loadOverview();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Could not add product',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    const retailPriceKes = Number(editPrice);
    if (!(retailPriceKes > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Invalid price',
        description: 'Retail price must be greater than zero.',
      });
      return;
    }
    setSubmitting(true);
    try {
      await victoriaApi.updateButcheryProduct(editingProduct.id, {
        retailPriceKes,
        costingMethod: editCostingMethod,
        manualRecipeCostKes:
          editCostingMethod === 'MANUAL_RECIPE' && Number(editRecipeCost) > 0
            ? Number(editRecipeCost)
            : null,
        availableInButchery: editAvailable,
      });
      pushToast({
        tone: 'success',
        title: 'Retail price updated',
        description: `${editingProduct.name} updated to ${formatKes(retailPriceKes)} / ${UNIT_LABEL[editingProduct.unit]}.`,
      });
      setEditingProduct(null);
      await loadOverview();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Could not update product.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleBranchStatus = async (
    branch: ButcheryLiveBranch,
    nextStatus: RetailButcheryStatusApi
  ) => {
    setSubmitting(true);
    try {
      await victoriaApi.updateButcheryBranchConfig(branch.id, { retailStatus: nextStatus });
      pushToast({
        tone: 'success',
        title: 'Branch rollout updated',
        description: `${branch.name} is now ${STATUS_BADGE[nextStatus].label}.`,
      });
      await loadOverview();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Branch update blocked',
        description: err instanceof Error ? err.message : 'Could not update branch.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSalesperson = async (e: React.FormEvent) => {
    e.preventDefault();
    const strongOk =
      spPassword.length >= 10 &&
      /[A-Z]/.test(spPassword) &&
      /[a-z]/.test(spPassword) &&
      /[0-9]/.test(spPassword) &&
      /[^A-Za-z0-9]/.test(spPassword);
    if (!spName.trim() || !spEmail.trim() || !strongOk || !spBranchId) {
      pushToast({
        tone: 'warning',
        title: 'Check salesperson form',
        description:
          'Provide name, email, active branch, and a strong password (10+ characters with uppercase, lowercase, number, and symbol).',
      });
      return;
    }
    setSubmitting(true);
    try {
      await victoriaApi.createButcherySalesperson({
        name: spName.trim(),
        email: spEmail.trim().toLowerCase(),
        phone: spPhone.trim(),
        password: spPassword,
        branchId: spBranchId,
      });
      pushToast({
        tone: 'success',
        title: 'Salesperson account created',
        description: `${spName.trim()} can now sign in strictly to their assigned retail counter.`,
      });
      setShowAddSalesperson(false);
      setSpName('');
      setSpEmail('');
      setSpPhone('+254 7');
      setSpPassword('');
      await loadOverview();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Could not create salesperson',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleSalespersonActive = async (sp: ButcherySalespersonSummary) => {
    setSubmitting(true);
    try {
      await victoriaApi.updateButcherySalesperson(sp.id, { active: !sp.active });
      pushToast({
        tone: 'success',
        title: sp.active ? 'Salesperson paused' : 'Salesperson reactivated',
        description: `${sp.name} (${sp.email}) is now ${sp.active ? 'inactive' : 'active'}.`,
      });
      await loadOverview();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Could not update salesperson.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSalespersonPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const strongOk =
      resetPasswordVal.length >= 10 &&
      /[A-Z]/.test(resetPasswordVal) &&
      /[a-z]/.test(resetPasswordVal) &&
      /[0-9]/.test(resetPasswordVal) &&
      /[^A-Za-z0-9]/.test(resetPasswordVal);
    if (!resetTarget || !strongOk) {
      pushToast({
        tone: 'warning',
        title: 'Password does not meet security rules',
        description:
          'Use at least 10 characters with uppercase, lowercase, number, and symbol (e.g. Gilgil#9942!).',
      });
      return;
    }
    setSubmitting(true);
    try {
      await victoriaApi.updateButcherySalesperson(resetTarget.id, {
        password: resetPasswordVal,
      });
      pushToast({
        tone: 'success',
        title: 'Password updated',
        description: `Password reset for ${resetTarget.name}. Active sessions were signed out.`,
      });
      setResetTarget(null);
      setResetPasswordVal('');
      await loadOverview();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Reset failed',
        description: err instanceof Error ? err.message : 'Could not reset password.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (sessionMode !== 'live') {
    return (
      <div className="space-y-5">
        {role === 'butchery_salesperson' && <MyWorkTodayPanel />}
        <div className="vb-card rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-3">
            <Store className="w-6 h-6 text-amber-400" />
            <div>
              <h2 className="text-lg font-bold" style={{ color: 'var(--vb-text)' }}>
                Gilgil Main Butchery (Live Backend Mode)
              </h2>
              <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
                You are currently in offline Demo Mode. Sign in with a live staff account to test the
                real Phase 1 Neon database branch, or open the interactive Demo preview.
              </p>
            </div>
          </div>
          {roleMeta.allowedModules.includes('butchery_demo') && (
            <button
              type="button"
              onClick={() => setActiveModule('butchery_demo')}
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
            >
              Open Interactive Butchery Demo
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Pinned Top Panel + 4-Step Flow for Butchery Counter Staff */}
      {role === 'butchery_salesperson' && (
        <>
          <MyWorkTodayPanel />
          <StepFlowBar
            heading="Your Butchery Counter Steps"
            subheading="Follow steps 1 to 4 from receiving meat to closing the counter."
            steps={butcherySteps}
          />
        </>
      )}

      {/* Phase 1 Live Banner */}
      <div
        className="vb-card rounded-3xl p-5 border flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
        style={{ borderColor: 'var(--vb-line-strong)' }}
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
              <Store className="w-3.5 h-3.5" />
              {activeBranch ? `${activeBranch.name} (${activeBranch.code})` : 'Gilgil Main Butchery'}
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/35">
              <ShieldCheck className="w-3.5 h-3.5" />
              M-Pesa BuyGoods: {activeBranch?.mpesaMode ?? 'SANDBOX'} (Live Till Protected)
            </span>
            {data?.actorScope.isSalespersonLocked ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-500/20 text-rose-200 border border-rose-500/40">
                <Lock className="w-3.5 h-3.5" />
                Salesperson Counter Lock Active
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sky-500/20 text-sky-200 border border-sky-500/35">
                Main Office Oversight · Phase 1 Live
              </span>
            )}
          </div>
          <h1 className="text-xl font-extrabold tracking-tight" style={{ color: 'var(--vb-text)' }}>
            {data?.actorScope.isSalespersonLocked
              ? `${activeBranch?.name ?? 'Gilgil Main Butchery'} — Sales Counter`
              : 'Victoria Butchery Subsystem — Gilgil Main & Controls'}
          </h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--vb-text-muted)' }}>
            {data?.actorScope.isSalespersonLocked
              ? 'Your account is restricted strictly to your assigned retail counter. Prices and product lists are controlled centrally by Main Office.'
              : 'Connected live to the isolated Neon test branch. Manage retail cuts (Beef, Goat, Chicken, Bone Soup, Other), units (kg, piece, cup), Gilgil Main + Coming Soon branches, and Salesperson accounts.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSimulateOffline((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${isOffline
              ? 'bg-amber-600/25 text-amber-200 border-amber-500/50'
              : 'border-[var(--vb-line-strong)]'
              }`}
            style={
              isOffline
                ? undefined
                : { color: 'var(--vb-text)', background: 'var(--vb-panel)' }
            }
            title="Test offline POS queueing & duplicate-safe sync without unplugging Wi-Fi"
          >
            {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 text-emerald-400" />}
            {browserOffline ? 'Offline (No Network)' : simulateOffline ? 'Simulated Offline (Go Online)' : 'Online · Test Offline'}
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
            style={{
              borderColor: 'var(--vb-line-strong)',
              color: 'var(--vb-text)',
              background: 'var(--vb-panel)',
            }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {data?.actorScope.canManageSetup && (
            <button
              type="button"
              onClick={() => setShowAddProduct(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Retail Product
            </button>
          )}
          {data?.actorScope.canManageUsers && (
            <button
              type="button"
              onClick={() => setShowAddSalesperson(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Add Salesperson
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-2xl p-4 border border-rose-500/40 bg-rose-500/10 text-rose-200 text-sm">
          {error}
        </div>
      )}

      {/* Navigation Tabs */}
      {data && (
        <div className="flex flex-wrap gap-2">
          {role !== 'finance' && (
            <button
              type="button"
              onClick={() => setTab('pos')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold border cursor-pointer ${tab === 'pos'
                ? 'bg-rose-600 text-white border-rose-500'
                : 'border-transparent hover:bg-[var(--vb-panel-hover)]'
                }`}
              style={tab === 'pos' ? undefined : { color: 'var(--vb-text)' }}
            >
              <ShoppingCart className="w-4 h-4" />
              Fast POS Counter
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold border cursor-pointer ${tab === 'stock'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'border-transparent hover:bg-[var(--vb-panel-hover)]'
              }`}
            style={tab === 'stock' ? undefined : { color: 'var(--vb-text)' }}
          >
            <Boxes className="w-4 h-4" />
            Stock, Losses &amp; EOD
          </button>
          <button
            type="button"
            onClick={() => setTab('orders_debts')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold border cursor-pointer ${tab === 'orders_debts'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'border-transparent hover:bg-[var(--vb-panel-hover)]'
              }`}
            style={tab === 'orders_debts' ? undefined : { color: 'var(--vb-text)' }}
          >
            <Truck className="w-4 h-4" />
            Carcass Orders &amp; Debts
          </button>
          <button
            type="button"
            onClick={() => setTab('analytics')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold border cursor-pointer ${tab === 'analytics'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'border-transparent hover:bg-[var(--vb-panel-hover)]'
              }`}
            style={tab === 'analytics' ? undefined : { color: 'var(--vb-text)' }}
          >
            <BarChart3 className="w-4 h-4" />
            {data.actorScope.canViewCosts ? 'P&L & Analytics' : 'Best & Slow Sellers'}
          </button>
          <button
            type="button"
            onClick={() => setTab('catalog')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold border cursor-pointer ${tab === 'catalog'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'border-transparent hover:bg-[var(--vb-panel-hover)]'
              }`}
            style={tab === 'catalog' ? undefined : { color: 'var(--vb-text)' }}
          >
            <Tag className="w-4 h-4" />
            {data.actorScope.isSalespersonLocked
              ? `Approved Price Board (${data.products.length})`
              : `Retail Catalog & Prices (${data.products.length})`}
          </button>
          {!data.actorScope.isSalespersonLocked && (
            <button
              type="button"
              onClick={() => setTab('branches')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold border cursor-pointer ${tab === 'branches'
                ? 'bg-rose-600 text-white border-rose-500'
                : 'border-transparent hover:bg-[var(--vb-panel-hover)]'
                }`}
              style={tab === 'branches' ? undefined : { color: 'var(--vb-text)' }}
            >
              <MapPin className="w-4 h-4" />
              Retail Branches ({data.branches.filter((b) => !b.isCentralPlant && b.retailStatus === 'ACTIVE').length})
            </button>
          )}
          {!data.actorScope.isSalespersonLocked &&
            (data.actorScope.canManageUsers || data.actorScope.canManageSetup) && (
              <button
                type="button"
                onClick={() => setTab('salespersons')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold border cursor-pointer ${tab === 'salespersons'
                  ? 'bg-rose-600 text-white border-rose-500'
                  : 'border-transparent hover:bg-[var(--vb-panel-hover)]'
                  }`}
                style={tab === 'salespersons' ? undefined : { color: 'var(--vb-text)' }}
              >
                <Users className="w-4 h-4" />
                Butchery Salespersons ({data.salespersons.length})
              </button>
            )}
        </div>
      )}

      {loading && !data && (
        <div className="vb-card rounded-3xl p-8 text-center text-sm" style={{ color: 'var(--vb-text-muted)' }}>
          Loading live Gilgil Butchery counter from database...
        </div>
      )}

      {/* TAB: FAST POS COUNTER */}
      {data && tab === 'pos' && activeBranch && (
        <ButcheryLivePosPanel
          products={data.products}
          posState={posState}
          branchId={activeBranch.id}
          isOffline={isOffline}
          onSaleCompleted={() => loadOverview(false)}
        />
      )}

      {/* TAB: LIVE STOCK, LOSSES & END-OF-DAY */}
      {data && tab === 'stock' && activeBranch && (
        <ButcheryLiveStockPanel
          products={data.products}
          posState={posState}
          branchId={activeBranch.id}
          canViewCosts={data.actorScope.canViewCosts}
          onStockChanged={() => loadOverview(false)}
        />
      )}

      {/* TAB: CARCASS ORDERS & DEBTS */}
      {data && tab === 'orders_debts' && activeBranch && (
        <ButcheryLiveOrdersDebtsPanel
          ordersDebts={ordersDebts}
          branchId={activeBranch.id}
          onChanged={() => loadOverview(false)}
        />
      )}

      {/* TAB: P&L, CARCASS COSTING & BEST/SLOW SELLERS ANALYTICS */}
      {data && tab === 'analytics' && activeBranch && (
        <ButcheryLiveAnalyticsPanel branchId={activeBranch.id} />
      )}

      {/* TAB: RETAIL CATALOG & PRICES */}
      {data && tab === 'catalog' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'BEEF', 'GOAT', 'LAMB', 'MUTTON', 'FISH', 'CHICKEN', 'CAPON', 'PORK', 'OTHER'] as const).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${categoryFilter === cat
                    ? 'bg-rose-600 text-white border-rose-500'
                    : 'border-[var(--vb-line)]'
                    }`}
                  style={
                    categoryFilter === cat
                      ? undefined
                      : { color: 'var(--vb-text-muted)', background: 'var(--vb-panel)' }
                  }
                >
                  {cat === 'ALL' ? `All (${data.products.length})` : CATEGORY_META[cat].label}
                </button>
              )
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredProducts.map((p) => {
              const catStyle = CATEGORY_META[p.category];
              return (
                <div
                  key={p.id}
                  className={`vb-card rounded-2xl p-4 border flex flex-col justify-between gap-3 ${!p.availableInButchery ? 'opacity-60' : ''
                    }`}
                  style={{ borderColor: 'var(--vb-line-strong)' }}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold border ${catStyle.tone}`}
                      >
                        {catStyle.label}
                      </span>
                      <span
                        className="text-[11px] font-mono px-2 py-0.5 rounded-lg border"
                        style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}
                      >
                        {p.sku}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold leading-snug" style={{ color: 'var(--vb-text)' }}>
                      {p.name}
                    </h3>
                    <div className="flex items-baseline justify-between gap-2 pt-1">
                      <div>
                        {p.retailPriceKes != null && p.retailPriceKes > 0 ? (
                          <>
                            <span className="text-lg font-extrabold text-emerald-400">
                              {formatKes(p.retailPriceKes)}
                            </span>
                            <span className="text-xs ml-1" style={{ color: 'var(--vb-text-muted)' }}>
                              / {UNIT_LABEL[p.unit]}
                            </span>
                          </>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            Price not set (Finance)
                          </span>
                        )}
                      </div>
                      <span className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                        {p.unit === 'KG'
                          ? 'Weighed per kg'
                          : `Std ${p.unitWeightKg} kg / ${UNIT_LABEL[p.unit]}`}
                      </span>
                    </div>
                  </div>

                  <div
                    className="pt-3 border-t flex items-center justify-between gap-2 text-[11px]"
                    style={{ borderColor: 'var(--vb-line)' }}
                  >
                    <div className="space-y-0.5">
                      <div style={{ color: 'var(--vb-text-muted)' }}>
                        {COSTING_LABEL[p.costingMethod]}
                      </div>
                      {data.actorScope.canViewCosts && (
                        <div className="font-semibold text-amber-300">
                          Cost:{' '}
                          {formatKes(
                            p.costingMethod === 'MANUAL_RECIPE' && p.manualRecipeCostKes != null
                              ? p.manualRecipeCostKes
                              : (p.standardCostPerKg ?? 0)
                          )}{' '}
                          / {p.costingMethod === 'MANUAL_RECIPE' ? UNIT_LABEL[p.unit] : 'kg'}
                        </div>
                      )}
                    </div>
                    {data.actorScope.canManageSetup ? (
                      <button
                        type="button"
                        onClick={() => openEditProduct(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer hover:bg-[var(--vb-panel-hover)]"
                        style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approved
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {data.actorScope.isSalespersonLocked && (
            <div
              className="vb-card rounded-2xl p-4 border grid grid-cols-1 md:grid-cols-3 gap-3 text-xs"
              style={{ borderColor: 'var(--vb-line)' }}
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold" style={{ color: 'var(--vb-text)' }}>
                    Phase 2 Active: Fast POS &amp; Live Stock
                  </p>
                  <p style={{ color: 'var(--vb-text-muted)' }}>
                    Cash, M-Pesa &amp; Credit checkout, FEFO stock deduction, losses &amp; EOD counts are live.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold" style={{ color: 'var(--vb-text)' }}>
                    Phase 3 Active: Carcass Orders &amp; Debts
                  </p>
                  <p style={{ color: 'var(--vb-text-muted)' }}>
                    Hotel &amp; Gilgil carcass orders and credit debt repayments are live.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold" style={{ color: 'var(--vb-text)' }}>
                    All 7 Phases Live: Scale, BuyGoods Till &amp; Offline Sync
                  </p>
                  <p style={{ color: 'var(--vb-text-muted)' }}>
                    Universal digital scale, Sandbox BuyGoods STK Push, and IndexedDB offline outbox are active.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RETAIL BRANCHES (Active Butcheries + Optional Reactivate / Add New) */}
      {data && !data.actorScope.isSalespersonLocked && tab === 'branches' && (() => {
        const activeBranches = data.branches.filter(
          (b) => !b.isCentralPlant && b.retailStatus === 'ACTIVE'
        );
        const inactiveBranches = data.branches.filter(
          (b) => !b.isCentralPlant && b.retailStatus !== 'ACTIVE'
        );
        const visibleBranches = showInactiveBranches
          ? [...activeBranches, ...inactiveBranches]
          : activeBranches;
        return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Showing <strong>{activeBranches.length}</strong> active retail{' '}
              {activeBranches.length === 1 ? 'butchery' : 'butcheries'}
              {inactiveBranches.length > 0 && !showInactiveBranches
                ? ` (${inactiveBranches.length} deactivated and hidden — history preserved)`
                : ''}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {data.actorScope.canManageSetup && inactiveBranches.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowInactiveBranches((v) => !v)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer hover:bg-[var(--vb-panel-hover)]"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  {showInactiveBranches
                    ? 'Hide Inactive Butcheries'
                    : `Show Inactive Butcheries (${inactiveBranches.length})`}
                </button>
              )}
              {data.actorScope.canManageSetup && (
                <button
                  type="button"
                  onClick={() => setShowAddBranch(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Butchery
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleBranches.map((branch) => {
            const badge = STATUS_BADGE[branch.retailStatus];
            return (
              <div
                key={branch.id}
                className="vb-card rounded-2xl p-4 border flex flex-col justify-between gap-3"
                style={{
                  borderColor: branch.isMainButchery
                    ? 'rgba(16, 185, 129, 0.55)'
                    : 'var(--vb-line-strong)',
                }}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    <span className="text-[11px] font-mono" style={{ color: 'var(--vb-text-soft)' }}>
                      {branch.code}
                    </span>
                  </div>
                  <div>
                    <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                      {branch.name}
                      {branch.isMainButchery && (
                        <span className="ml-2 text-[10px] font-bold uppercase text-emerald-400">
                          ★ Main Branch
                        </span>
                      )}
                    </h3>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                      {branch.city} · {branch.address}
                    </p>
                  </div>
                  <div
                    className="text-[11px] rounded-xl p-2.5 space-y-1 border"
                    style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}
                  >
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--vb-text-soft)' }}>M-Pesa Channel</span>
                      <span className="font-semibold text-amber-300">
                        BuyGoods Till {branch.mpesaTillNumber || '174379'} ({branch.mpesaMode})
                      </span>
                    </div>
                    {data.actorScope.canManageSetup && !branch.isCentralPlant && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span style={{ color: 'var(--vb-text-soft)' }}>Sandbox Till #</span>
                        <div className="flex items-center gap-1">
                          <input
                            defaultValue={branch.mpesaTillNumber ?? ''}
                            placeholder="e.g. 174379"
                            onBlur={(e) => {
                              const nextTill = e.target.value.trim() || null;
                              if (nextTill === (branch.mpesaTillNumber ?? null)) return;
                              setSubmitting(true);
                              victoriaApi
                                .updateButcheryBranchConfig(branch.id, { mpesaTillNumber: nextTill })
                                .then(() => {
                                  pushToast({
                                    tone: 'success',
                                    title: 'Sandbox Till Number saved',
                                    description: `${branch.name} BuyGoods Sandbox Till updated (Live Till stays locked).`,
                                  });
                                  return loadOverview(false);
                                })
                                .catch((err) => {
                                  pushToast({
                                    tone: 'danger',
                                    title: 'Till update failed',
                                    description: err instanceof Error ? err.message : 'Failed.',
                                  });
                                })
                                .finally(() => setSubmitting(false));
                            }}
                            className="w-24 px-2 py-0.5 rounded-lg border bg-transparent font-mono text-[11px]"
                            style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                          />
                        </div>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--vb-text-soft)' }}>Scale Mode</span>
                      {data.actorScope.canManageSetup && !branch.isCentralPlant ? (
                        <select
                          value={branch.scaleProtocol}
                          disabled={submitting}
                          onChange={(e) => {
                            const nextProtocol = e.target.value;
                            setSubmitting(true);
                            victoriaApi
                              .updateButcheryBranchConfig(branch.id, { scaleProtocol: nextProtocol })
                              .then(() => {
                                pushToast({
                                  tone: 'success',
                                  title: 'Branch scale mode saved',
                                  description: `${branch.name} set to ${nextProtocol}.`,
                                });
                                return loadOverview(false);
                              })
                              .catch((err) => {
                                pushToast({
                                  tone: 'danger',
                                  title: 'Could not save scale mode',
                                  description:
                                    err instanceof Error ? err.message : 'Update failed.',
                                });
                              })
                              .finally(() => setSubmitting(false));
                          }}
                          className="px-2 py-0.5 rounded-lg border bg-[var(--vb-panel)] text-[11px]"
                          style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                        >
                          {SCALE_PROTOCOL_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.shortLabel}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span style={{ color: 'var(--vb-text)' }}>{branch.scaleProtocol}</span>
                      )}
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--vb-text-soft)' }}>Offline Queue</span>
                      <span style={{ color: 'var(--vb-text)' }}>
                        {branch.allowOfflineSales ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                  </div>
                  {branch.notes && (
                    <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                      {branch.notes}
                    </p>
                  )}
                </div>

                {data.actorScope.canManageSetup && !branch.isCentralPlant && (
                  <div className="pt-2 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--vb-line)' }}>
                    <span className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                      Rollout Status:
                    </span>
                    <div className="flex gap-1.5">
                      {branch.retailStatus !== 'ACTIVE' ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleToggleBranchStatus(branch, 'ACTIVE')}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600/80 text-white hover:bg-emerald-500 cursor-pointer"
                        >
                          Activate
                        </button>
                      ) : !branch.isMainButchery ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleToggleBranchStatus(branch, 'PAUSED')}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-600/80 text-white hover:bg-amber-500 cursor-pointer"
                        >
                          Deactivate
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-400">
                          Primary Active Shop
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </div>
        );
      })()}

      {/* TAB 3: BUTCHERY SALESPERSONS (Main Office Admin) */}
      {data && !data.actorScope.isSalespersonLocked && tab === 'salespersons' && (
        <div className="vb-card rounded-3xl p-5 border space-y-4" style={{ borderColor: 'var(--vb-line-strong)' }}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                Locked Butchery Salesperson Accounts
              </h2>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Accounts with role <code>BUTCHERY_SALESPERSON</code> open strictly their assigned
                retail counter and cannot access Main Office, Finance, Store, or Procurement.
              </p>
            </div>
            {data.actorScope.canManageUsers && (
              <button
                type="button"
                onClick={() => setShowAddSalesperson(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer self-start"
              >
                <UserPlus className="w-4 h-4" />
                New Salesperson
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                  <th className="py-2 pr-4">Staff Member</th>
                  <th className="py-2 pr-4">Email Login</th>
                  <th className="py-2 pr-4">Assigned Butchery</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.salespersons.map((sp) => (
                  <tr
                    key={sp.id}
                    className="border-b last:border-b-0"
                    style={{ borderColor: 'var(--vb-line)' }}
                  >
                    <td className="py-3 pr-4 font-semibold" style={{ color: 'var(--vb-text)' }}>
                      {sp.name}
                      <div className="text-[11px] font-normal" style={{ color: 'var(--vb-text-soft)' }}>
                        {sp.phone}
                      </div>
                    </td>
                    <td className="py-3 pr-4 font-mono" style={{ color: 'var(--vb-text-muted)' }}>
                      {sp.email}
                    </td>
                    <td className="py-3 pr-4" style={{ color: 'var(--vb-text)' }}>
                      {sp.branch.name} ({sp.branch.code})
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${sp.active
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          }`}
                      >
                        {sp.active ? 'ACTIVE' : 'PAUSED'}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      {data.actorScope.canManageUsers ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(sp);
                              setResetPasswordVal('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer hover:bg-[var(--vb-panel-hover)]"
                            style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Set Password
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleToggleSalespersonActive(sp)}
                            className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer hover:bg-[var(--vb-panel-hover)]"
                            style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
                          >
                            {sp.active ? 'Pause' : 'Reactivate'}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                          Admin only
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {data.salespersons.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                      No butchery salesperson accounts yet. Click “New Salesperson” to create one.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: ADD NEW BUTCHERY BRANCH */}
      {showAddBranch && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateBranch}
            className="vb-card rounded-3xl p-6 border w-full max-w-lg space-y-4"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--vb-text)' }}>
                Add Retail Butchery
              </h3>
              <button
                type="button"
                onClick={() => setShowAddBranch(false)}
                className="p-1.5 rounded-full cursor-pointer"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Branch Code</span>
                <input
                  value={brCode}
                  onChange={(e) => setBrCode(e.target.value.toUpperCase())}
                  placeholder="e.g. NVS-MAIN"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent font-mono"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Town / City</span>
                <input
                  value={brCity}
                  onChange={(e) => setBrCity(e.target.value)}
                  placeholder="e.g. Naivasha"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span style={{ color: 'var(--vb-text-muted)' }}>Butchery Name</span>
                <input
                  value={brName}
                  onChange={(e) => setBrName(e.target.value)}
                  placeholder="e.g. Naivasha Main Butchery"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span style={{ color: 'var(--vb-text-muted)' }}>Physical Address</span>
                <input
                  value={brAddress}
                  onChange={(e) => setBrAddress(e.target.value)}
                  placeholder="e.g. Moi Avenue, Town Center"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Branch Manager</span>
                <input
                  value={brManager}
                  onChange={(e) => setBrManager(e.target.value)}
                  placeholder="Full name"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Phone</span>
                <input
                  value={brPhone}
                  onChange={(e) => setBrPhone(e.target.value)}
                  placeholder="+254 7..."
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddBranch(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Saving...' : 'Save & Activate Butchery'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADD RETAIL PRODUCT */}
      {showAddProduct && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateProduct}
            className="vb-card rounded-3xl p-6 border w-full max-w-lg space-y-4 max-h-[90vh] overflow-y-auto"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--vb-text)' }}>
                Add Retail Butchery Product
              </h3>
              <button
                type="button"
                onClick={() => setShowAddProduct(false)}
                className="p-1.5 rounded-full cursor-pointer"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>SKU Code</span>
                <input
                  value={newSku}
                  onChange={(e) => setNewSku(e.target.value)}
                  placeholder="e.g. CHK-WINGS-KG"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Category</span>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as ButcheryLiveProduct['category'])}
                  className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  <option value="BEEF">Beef</option>
                  <option value="GOAT">Goat</option>
                  <option value="LAMB">Lamb</option>
                  <option value="MUTTON">Mutton</option>
                  <option value="FISH">Fish</option>
                  <option value="CHICKEN">Chicken</option>
                  <option value="CAPON">Capon</option>
                  <option value="PORK">Pork</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span style={{ color: 'var(--vb-text-muted)' }}>Product Name</span>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Fresh Chicken Wings or Hot Goat Bone Soup"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Selling Unit</span>
                <select
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value as ButcheryLiveProduct['unit'])}
                  className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  <option value="KG">Weight (kg)</option>
                  <option value="PIECE">Piece (pc)</option>
                  <option value="CUP">Cup (soup)</option>
                  <option value="TRAY">Tray</option>
                  <option value="CARTON">Carton</option>
                </select>
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Avg Weight per Unit (kg)</span>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  value={newWeightKg}
                  onChange={(e) => setNewWeightKg(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>
                  Retail Price (KES / {UNIT_LABEL[newUnit]})
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={newRetailPrice}
                  onChange={(e) => setNewRetailPrice(e.target.value)}
                  placeholder="e.g. 750"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>
                  Base / Recipe Cost (KES)
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={newStandardCost}
                  onChange={(e) => setNewStandardCost(e.target.value)}
                  placeholder="e.g. 520"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span style={{ color: 'var(--vb-text-muted)' }}>P&L Costing Method</span>
                <select
                  value={newCostingMethod}
                  onChange={(e) => setNewCostingMethod(e.target.value as CutCostingMethodApi)}
                  className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  <option value="SALES_VALUE_ALLOCATION">
                    Carcass Sales-Value Split (Beef / Goat cuts)
                  </option>
                  <option value="MANUAL_RECIPE">
                    Manual Recipe Cost (Bone Soup / Whole Chicken)
                  </option>
                  <option value="STANDARD_COST">Standard Unit Cost</option>
                </select>
              </label>
              {newCostingMethod === 'SALES_VALUE_ALLOCATION' &&
                (data?.rawCarcassProducts.length ?? 0) > 0 && (
                  <label className="space-y-1 sm:col-span-2">
                    <span style={{ color: 'var(--vb-text-muted)' }}>Link to Raw Carcass</span>
                    <select
                      value={newCarcassId}
                      onChange={(e) => setNewCarcassId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                      style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                    >
                      <option value="">— Select source carcass —</option>
                      {data?.rawCarcassProducts.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.sku})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddProduct(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
              >
                {submitting ? 'Saving...' : 'Save to Gilgil Catalog'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT PRODUCT PRICE / COSTING */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdateProduct}
            className="vb-card rounded-3xl p-6 border w-full max-w-md space-y-4"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--vb-text)' }}>
                Edit {editingProduct.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="p-1.5 rounded-full cursor-pointer"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>
                  Retail Selling Price (KES / {UNIT_LABEL[editingProduct.unit]})
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>

              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Costing Method</span>
                <select
                  value={editCostingMethod}
                  onChange={(e) => setEditCostingMethod(e.target.value as CutCostingMethodApi)}
                  className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  <option value="SALES_VALUE_ALLOCATION">Carcass Sales-Value Split</option>
                  <option value="MANUAL_RECIPE">Manual Recipe Cost</option>
                  <option value="STANDARD_COST">Standard Cost</option>
                </select>
              </label>

              {editCostingMethod === 'MANUAL_RECIPE' && (
                <label className="block space-y-1">
                  <span style={{ color: 'var(--vb-text-muted)' }}>
                    Manual Recipe Cost (KES / {UNIT_LABEL[editingProduct.unit]})
                  </span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={editRecipeCost}
                    onChange={(e) => setEditRecipeCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border bg-transparent"
                    style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                  />
                </label>
              )}

              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editAvailable}
                  onChange={(e) => setEditAvailable(e.target.checked)}
                />
                <span style={{ color: 'var(--vb-text)' }}>
                  Visible for sale on Butchery Counter
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
              >
                {submitting ? 'Updating...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADD SALESPERSON */}
      {showAddSalesperson && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSalesperson}
            className="vb-card rounded-3xl p-6 border w-full max-w-md space-y-4"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--vb-text)' }}>
                Create Butchery Salesperson
              </h3>
              <button
                type="button"
                onClick={() => setShowAddSalesperson(false)}
                className="p-1.5 rounded-full cursor-pointer"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Full Name</span>
                <input
                  value={spName}
                  onChange={(e) => setSpName(e.target.value)}
                  placeholder="e.g. John Mwangi"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Login Email</span>
                <input
                  type="email"
                  value={spEmail}
                  onChange={(e) => setSpEmail(e.target.value)}
                  placeholder="e.g. john.gilgil@victoriabutchery.co.ke"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Phone Number</span>
                <input
                  value={spPhone}
                  onChange={(e) => setSpPhone(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Active Retail Butchery</span>
                <select
                  value={spBranchId}
                  onChange={(e) => setSpBranchId(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  {activeRetailBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Initial Password (min 8 chars)</span>
                <input
                  type="password"
                  minLength={8}
                  value={spPassword}
                  onChange={(e) => setSpPassword(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddSalesperson(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
              >
                {submitting ? 'Creating...' : 'Create Salesperson'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RESET SALESPERSON PASSWORD */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleResetSalespersonPassword}
            className="vb-card rounded-3xl p-6 border w-full max-w-sm space-y-4"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--vb-text)' }}>
                Set Password · {resetTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1.5 rounded-full cursor-pointer"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--vb-text-muted)' }}>New Password (min 8 characters)</span>
              <input
                type="password"
                minLength={8}
                value={resetPasswordVal}
                onChange={(e) => setResetPasswordVal(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border bg-transparent"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
              >
                {submitting ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
