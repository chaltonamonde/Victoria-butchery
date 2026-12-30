import { Tag } from 'lucide-react';
import { useState, type CSSProperties, type FormEvent } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { Product, ProductCategory, SellingUnit } from '../../types/domain';
import { formatKes } from '../../utils/formatters';
import { ModalShell } from '../ui/MotionPrimitives';

interface CatalogProductModalProps {
  product?: Product | null;
  onClose: () => void;
}

const INPUT_STYLE: CSSProperties = {
  backgroundColor: 'var(--vb-bg-elevated)',
  borderColor: 'var(--vb-line)',
  color: 'var(--vb-text)',
};

export function CatalogProductModal({ product, onClose }: CatalogProductModalProps) {
  const { addProduct, updateProductPrices, roleMeta } = useVictoriaStore();
  const isEdit = Boolean(product);

  const [sku, setSku] = useState(product?.sku ?? '');
  const [name, setName] = useState(product?.name ?? '');
  const [category, setCategory] = useState<ProductCategory>(product?.category ?? 'beef');
  const [isRawInput, setIsRawInput] = useState(product?.isRawInput ?? false);
  const [unit, setUnit] = useState<SellingUnit>(product?.unit ?? 'kg');
  const [unitWeightKg, setUnitWeightKg] = useState<number>(product?.unitWeightKg ?? 1);
  const [standardCostPerKg, setStandardCostPerKg] = useState<number>(
    product ? product.standardCostPerKg : 480
  );
  const [reorderLevelKg, setReorderLevelKg] = useState<number>(product?.reorderLevelKg ?? 120);
  const [taxCategory, setTaxCategory] = useState<'EXEMPT' | 'VAT_16'>(
    product?.taxCategory ?? 'EXEMPT'
  );
  const [etimsItemCode, setEtimsItemCode] = useState(product?.etimsItemCode ?? 'KE1NTXU0099');

  const [internalBranchPrice, setInternalBranchPrice] = useState<number>(
    product ? product.tierPrices.internal_branch : 540
  );
  const [keySupermarketPrice, setKeySupermarketPrice] = useState<number>(
    product ? product.tierPrices.key_supermarket : 650
  );
  const [corporateHotelPrice, setCorporateHotelPrice] = useState<number>(
    product ? product.tierPrices.corporate_hotel : 690
  );
  const [smallButcheryPrice, setSmallButcheryPrice] = useState<number>(
    product ? product.tierPrices.small_butchery : 720
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setFormError(null);

    if (!roleMeta.canEditFinance) {
      setFormError('Only CEO / Admin or Finance & Accounts can edit catalog cuts and pricing.');
      return;
    }

    if (
      standardCostPerKg <= 0 ||
      reorderLevelKg < 0 ||
      internalBranchPrice <= 0 ||
      keySupermarketPrice <= 0 ||
      corporateHotelPrice <= 0 ||
      smallButcheryPrice <= 0
    ) {
      setFormError('Standard cost and all 4 contract tier prices must be positive numbers.');
      return;
    }

    const tierPrices = {
      internal_branch: internalBranchPrice,
      key_supermarket: keySupermarketPrice,
      corporate_hotel: corporateHotelPrice,
      small_butchery: smallButcheryPrice,
    };

    if (isEdit && product) {
      setBusy(true);
      try {
        const res = await updateProductPrices({
          productId: product.id,
          standardCostPerKg,
          reorderLevelKg,
          tierPrices,
        });
        if (!res.ok) {
          setFormError(res.message);
          return;
        }
        onClose();
      } finally {
        setBusy(false);
      }
      return;
    }

    if (sku.trim().length < 3 || name.trim().length < 2 || etimsItemCode.trim().length < 3) {
      setFormError('Enter SKU (3+ chars), cut name (2+ chars), and eTIMS item code (3+ chars).');
      return;
    }
    if (unitWeightKg <= 0) {
      setFormError('Unit weight must be greater than zero.');
      return;
    }

    setBusy(true);
    try {
      const res = await addProduct({
        sku,
        name,
        category,
        isRawInput,
        unit,
        unitWeightKg,
        standardCostPerKg,
        reorderLevelKg,
        taxCategory,
        etimsItemCode,
        tierPrices,
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open
      onClose={onClose}
      title={isEdit ? `Edit Catalog Pricing · ${product?.name}` : 'Add New Meat Cut / Catalog SKU'}
      subtitle={
        isEdit
          ? `SKU ${product?.sku} · Adjust standard cost, reorder threshold, and 4-tier contract prices.`
          : 'Creates an active product SKU with standard cost, reorder threshold, eTIMS code, and 4-tier rates.'
      }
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

        {!isEdit && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">SKU Code</label>
              <input
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
                placeholder="e.g. BF-OXTAIL-1KG"
                className="w-full px-3 py-2 rounded-xl border text-sm font-mono"
                style={INPUT_STYLE}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Cut / Product Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Beef Oxtail Select"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={INPUT_STYLE}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ProductCategory)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={INPUT_STYLE}
              >
                <option value="beef">Beef &amp; Primals</option>
                <option value="goat_lamb">Goat &amp; Lamb</option>
                <option value="chicken">Poultry / Chicken</option>
                <option value="fish">Fish</option>
                <option value="soup">Soup &amp; Bones</option>
                <option value="value_added">Value-Added &amp; Packs</option>
                <option value="other">Other Cuts</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Selling Unit</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as SellingUnit)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={INPUT_STYLE}
              >
                <option value="kg">Kilograms (kg)</option>
                <option value="tray">Tray</option>
                <option value="carton">Carton</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Unit Weight (kg)</label>
              <input
                type="number"
                min={0.1}
                step={0.1}
                required
                value={unitWeightKg}
                onChange={(e) => setUnitWeightKg(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={INPUT_STYLE}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Tax Class &amp; eTIMS</label>
              <div className="flex gap-2">
                <select
                  value={taxCategory}
                  onChange={(e) => setTaxCategory(e.target.value as 'EXEMPT' | 'VAT_16')}
                  className="px-2.5 py-2 rounded-xl border text-xs font-semibold"
                  style={INPUT_STYLE}
                >
                  <option value="EXEMPT">EXEMPT</option>
                  <option value="VAT_16">16% VAT</option>
                </select>
                <input
                  type="text"
                  required
                  value={etimsItemCode}
                  onChange={(e) => setEtimsItemCode(e.target.value.toUpperCase())}
                  placeholder="KE1NTXU0099"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border text-xs font-mono"
                  style={INPUT_STYLE}
                />
              </div>
            </div>

            <label className="sm:col-span-2 flex items-center gap-2 text-xs pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={isRawInput}
                onChange={(e) => setIsRawInput(e.target.checked)}
                className="rounded"
              />
              <span>
                Raw intake SKU (used in Purchase Orders &amp; Production, hidden from B2B/POS sales menus)
              </span>
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="block text-xs font-semibold mb-1">Standard Cost (KSh / kg)</label>
            <input
              type="number"
              min={1}
              step={1}
              required
              value={standardCostPerKg}
              onChange={(e) => setStandardCostPerKg(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
              style={INPUT_STYLE}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Reorder Alert Level (kg)</label>
            <input
              type="number"
              min={0}
              step={5}
              required
              value={reorderLevelKg}
              onChange={(e) => setReorderLevelKg(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
              style={INPUT_STYLE}
            />
          </div>
        </div>

        <div
          className="rounded-xl p-3.5 border space-y-3"
          style={{ borderColor: 'var(--vb-line-gold)', backgroundColor: 'var(--vb-bg-elevated)' }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold inline-flex items-center gap-1.5" style={{ color: 'var(--vb-gold)' }}>
              <Tag className="w-3.5 h-3.5" />
              4-Tier Selling Prices (KSh per {unit})
            </span>
            <span className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
              Supermarket ref: {formatKes(keySupermarketPrice)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Internal Branch</label>
              <input
                type="number"
                min={1}
                step={5}
                required
                value={internalBranchPrice}
                onChange={(e) => setInternalBranchPrice(Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-lg border text-sm tabular-nums"
                style={INPUT_STYLE}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Key Supermarket</label>
              <input
                type="number"
                min={1}
                step={5}
                required
                value={keySupermarketPrice}
                onChange={(e) => setKeySupermarketPrice(Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-lg border text-sm tabular-nums"
                style={INPUT_STYLE}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Corporate / Hotel</label>
              <input
                type="number"
                min={1}
                step={5}
                required
                value={corporateHotelPrice}
                onChange={(e) => setCorporateHotelPrice(Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-lg border text-sm tabular-nums"
                style={INPUT_STYLE}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Small Butchery</label>
              <input
                type="number"
                min={1}
                step={5}
                required
                value={smallButcheryPrice}
                onChange={(e) => setSmallButcheryPrice(Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-lg border text-sm tabular-nums"
                style={INPUT_STYLE}
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Saving...' : isEdit ? 'Save Tier Prices' : 'Create Meat Cut'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

