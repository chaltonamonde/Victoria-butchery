import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  Plug,
  PlugZap,
  RotateCcw,
  Scale,
  Sparkles,
  Unplug,
} from 'lucide-react';
import type { ButcheryLiveProduct } from '../../api/victoriaApi';
import {
  connectWebSerialScale,
  isWebSerialSupported,
  parseWeightBarcode,
  SCALE_PROTOCOL_OPTIONS,
  type ScaleProtocolId,
  type ScaleReading,
  type SerialScaleHandle,
} from '../../lib/digitalScale';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes } from '../../utils/formatters';

interface Props {
  branchScaleProtocol: string;
  weightProducts: ButcheryLiveProduct[];
  onAddWeightedCut: (product: ButcheryLiveProduct, weightKg: number, scaleMeasured: boolean) => void;
}

const SIMULATED_MEAT_WEIGHTS = [0.55, 0.825, 1.15, 1.48, 1.925, 2.34, 3.12];

export function ButcheryScaleBar({
  branchScaleProtocol,
  weightProducts,
  onAddWeightedCut,
}: Props) {
  const { pushToast } = useVictoriaStore();
  const initialProtocol: ScaleProtocolId = SCALE_PROTOCOL_OPTIONS.some(
    (p) => p.id === branchScaleProtocol
  )
    ? (branchScaleProtocol as ScaleProtocolId)
    : 'SIMULATOR';

  const [protocol, setProtocol] = useState<ScaleProtocolId>(initialProtocol);
  const [baudRate, setBaudRate] = useState(9600);
  const [connected, setConnected] = useState(false);
  const [reading, setReading] = useState<ScaleReading | null>(null);
  const [tareKg, setTareKg] = useState(0);
  const [selectedProdId, setSelectedProdId] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [simIndex, setSimIndex] = useState(0);
  const handleRef = useRef<SerialScaleHandle | null>(null);

  const webSerialAvailable = useMemo(() => isWebSerialSupported(), []);

  useEffect(() => {
    return () => {
      if (handleRef.current) {
        void handleRef.current.disconnect();
        handleRef.current = null;
      }
    };
  }, []);

  const selectedProduct = useMemo(
    () =>
      weightProducts.find((p) => p.id === selectedProdId) ?? weightProducts[0] ?? null,
    [weightProducts, selectedProdId]
  );

  const netKg = useMemo(() => {
    if (!reading) return 0;
    return Math.max(0, Math.round((reading.grossKg - tareKg) * 1000) / 1000);
  }, [reading, tareKg]);

  const isSerialProtocol = protocol.startsWith('SERIAL_');

  const handleConnectSerial = async () => {
    try {
      if (handleRef.current) {
        await handleRef.current.disconnect();
        handleRef.current = null;
      }
      const handle = await connectWebSerialScale({
        protocol: isSerialProtocol ? protocol : 'SERIAL_GENERIC_ASCII',
        baudRate,
        onReading: (next) => setReading(next),
        onError: (msg) => {
          setConnected(false);
          pushToast({
            tone: 'warning',
            title: 'Scale disconnected — manual entry ready',
            description: msg,
          });
        },
      });
      handleRef.current = handle;
      setConnected(true);
      pushToast({
        tone: 'success',
        title: 'Digital scale connected',
        description: `Streaming live weight via ${protocol} (${baudRate} baud).`,
      });
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Could not connect scale',
        description:
          err instanceof Error
            ? err.message
            : 'Use Scale Simulator or Manual Weight Backup instead.',
      });
    }
  };

  const handleDisconnect = async () => {
    if (handleRef.current) {
      await handleRef.current.disconnect();
      handleRef.current = null;
    }
    setConnected(false);
    setReading(null);
    setTareKg(0);
  };

  const handleSimulateWeigh = () => {
    const wt = SIMULATED_MEAT_WEIGHTS[simIndex % SIMULATED_MEAT_WEIGHTS.length];
    setSimIndex((i) => i + 1);
    setReading({
      grossKg: wt,
      stable: true,
      rawFrame: `ST,GS,+ ${wt.toFixed(3).padStart(7, '0')}kg`,
      protocol: 'SIMULATOR',
      timestampMs: Date.now(),
    });
  };

  const handleSendToCart = () => {
    if (!selectedProduct) return;
    if (!(selectedProduct.retailPriceKes != null && selectedProduct.retailPriceKes > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Price not set yet',
        description: `${selectedProduct.name} cannot be sold until Finance sets its price.`,
      });
      return;
    }
    if (!(netKg > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Scale reads 0.000 kg',
        description: 'Place meat on the scale (or click Simulate Weight) first.',
      });
      return;
    }
    if (reading && !reading.stable) {
      pushToast({
        tone: 'warning',
        title: 'Wait for stable weight',
        description: 'Scale reading is still settling. Wait 1 second before capturing.',
      });
      return;
    }
    if (!(selectedProduct.retailPriceKes != null && selectedProduct.retailPriceKes > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Price not set yet',
        description: `${selectedProduct.name} cannot be added until Finance sets its retail price.`,
      });
      return;
    }
    onAddWeightedCut(selectedProduct, netKg, true);
    pushToast({
      tone: 'success',
      title: `Weighed ${netKg.toFixed(3)} kg captured`,
      description: `${selectedProduct.name} (${formatKes(netKg * selectedProduct.retailPriceKes)}) added to cart from scale.`,
    });
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseWeightBarcode(barcodeInput);
    if (!parsed) {
      pushToast({
        tone: 'warning',
        title: 'Invalid weight barcode',
        description:
          'Scan a 13-digit weight sticker starting with 20–29 (e.g. 2000101014507 for 1.450 kg).',
      });
      return;
    }
    if (!selectedProduct) return;
    if (!(selectedProduct.retailPriceKes != null && selectedProduct.retailPriceKes > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Price not set yet',
        description: `${selectedProduct.name} cannot be scanned until Finance sets its retail price.`,
      });
      return;
    }
    setReading({
      grossKg: parsed.weightKg,
      stable: true,
      rawFrame: `EAN13:${parsed.rawBarcode}`,
      protocol: 'BARCODE_EAN13_WEIGHT',
      timestampMs: Date.now(),
    });
    onAddWeightedCut(selectedProduct, parsed.weightKg, true);
    setBarcodeInput('');
    pushToast({
      tone: 'success',
      title: `Barcode weight ${parsed.weightKg.toFixed(3)} kg scanned`,
      description: `PLU ${parsed.pluCode} → ${selectedProduct.name} added to cart.`,
    });
  };

  return (
    <div
      className="vb-card rounded-3xl p-4 border space-y-3"
      style={{
        borderColor: connected ? 'rgba(16, 185, 129, 0.55)' : 'var(--vb-line-strong)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold" style={{ color: 'var(--vb-text)' }}>
            <Scale className="w-4 h-4 text-sky-400" />
            Counter Digital Scale
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${connected
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
              : protocol === 'SIMULATOR'
                ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
              }`}
          >
            {connected ? (
              <>
                <PlugZap className="w-3 h-3" />
                Live Serial Connected
              </>
            ) : protocol === 'SIMULATOR' ? (
              'Simulator Ready · Manual Always Active'
            ) : protocol === 'BARCODE_EAN13_WEIGHT' ? (
              'Barcode Scanner Mode · Manual Active'
            ) : (
              'Ready · Manual Weight Backup Active'
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={protocol}
            onChange={(e) => setProtocol(e.target.value as ScaleProtocolId)}
            aria-label="Select digital scale driver"
            className="px-2.5 py-1.5 rounded-xl border bg-[var(--vb-panel)] text-xs"
            style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
          >
            {SCALE_PROTOCOL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.shortLabel}
              </option>
            ))}
          </select>

          {isSerialProtocol && (
            <>
              <select
                value={baudRate}
                onChange={(e) => setBaudRate(Number(e.target.value))}
                aria-label="Serial baud rate"
                className="px-2 py-1.5 rounded-xl border bg-[var(--vb-panel)] text-xs"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              >
                <option value={4800}>4800 baud</option>
                <option value={9600}>9600 baud</option>
                <option value={19200}>19200 baud</option>
              </select>
              {connected ? (
                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold bg-rose-600/80 text-white hover:bg-rose-500 cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleConnectSerial()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold bg-sky-600 text-white hover:bg-sky-500 cursor-pointer"
                  title={
                    webSerialAvailable
                      ? 'Open Chrome/Edge COM port picker for USB/RS-232 scale'
                      : 'Requires desktop Chrome or Edge'
                  }
                >
                  <Plug className="w-3.5 h-3.5" />
                  Connect Scale
                </button>
              )}
            </>
          )}

          {protocol === 'SIMULATOR' && (
            <button
              type="button"
              onClick={handleSimulateWeigh}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold bg-sky-600 text-white hover:bg-sky-500 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Simulate Weigh
            </button>
          )}
        </div>
      </div>

      {/* Main Digital Readout + Cut Capture Row */}
      {protocol !== 'MANUAL_ONLY' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          {/* LCD Readout */}
          <div
            className="lg:col-span-4 rounded-2xl p-3 border flex items-center justify-between"
            style={{ borderColor: 'rgba(56, 189, 248, 0.35)', background: 'rgba(15, 23, 42, 0.72)' }}
          >
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Net Weight {tareKg > 0 ? `(Tare ${tareKg.toFixed(3)} kg)` : ''}
              </div>
              <div className="text-2xl font-mono font-black text-emerald-400 leading-tight">
                {netKg.toFixed(3)} <span className="text-sm font-semibold text-emerald-300">kg</span>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${!reading
                  ? 'bg-slate-700 text-slate-300'
                  : reading.stable
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                  }`}
              >
                {!reading ? 'IDLE' : reading.stable ? 'STABLE' : 'SETTLING'}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (tareKg > 0) {
                    setTareKg(0);
                  } else if (reading) {
                    setTareKg(reading.grossKg);
                  }
                }}
                className="inline-flex items-center gap-1 text-[10px] text-slate-300 hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                {tareKg > 0 ? 'Clear Tare' : 'Tare'}
              </button>
            </div>
          </div>

          {/* Select Weighed Cut + 1-Tap Capture */}
          <div className="lg:col-span-8 flex flex-col sm:flex-row gap-2">
            <select
              value={selectedProduct?.id ?? ''}
              onChange={(e) => setSelectedProdId(e.target.value)}
              aria-label="Select weighed cut"
              className="flex-1 px-3 py-2 rounded-xl border bg-[var(--vb-panel)] text-xs"
              style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
            >
              {weightProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.retailPriceKes != null && p.retailPriceKes > 0 ? `${formatKes(p.retailPriceKes)}/kg` : 'Price not set'})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!(netKg > 0) || !selectedProduct || !(selectedProduct.retailPriceKes != null && selectedProduct.retailPriceKes > 0)}
              onClick={handleSendToCart}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer shrink-0"
            >
              <CheckCircle2 className="w-4 h-4" />
              Add {netKg.toFixed(3)} kg
              {selectedProduct && selectedProduct.retailPriceKes != null && selectedProduct.retailPriceKes > 0 && netKg > 0
                ? ` (${formatKes(netKg * selectedProduct.retailPriceKes)})`
                : ''}
            </button>
          </div>
        </div>
      )}

      {/* Barcode Label Scanner Mode */}
      {protocol === 'BARCODE_EAN13_WEIGHT' && (
        <form onSubmit={handleBarcodeSubmit} className="flex flex-wrap gap-2 items-center text-xs pt-1">
          <div className="flex items-center gap-1.5 flex-1 min-w-[220px]">
            <Barcode className="w-4 h-4 text-amber-400 shrink-0" />
            <input
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Scan 13-digit label sticker (e.g. 2000101014507 = 1.450 kg)"
              className="w-full px-3 py-1.5 rounded-xl border bg-transparent font-mono"
              style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
            />
          </div>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-xl font-bold bg-amber-600 text-white hover:bg-amber-500 cursor-pointer"
          >
            Parse Barcode
          </button>
          <button
            type="button"
            onClick={() => setBarcodeInput('2000101014507')}
            className="px-2.5 py-1.5 rounded-xl border text-[11px] cursor-pointer"
            style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
          >
            Sample 1.45 kg Sticker
          </button>
        </form>
      )}
    </div>
  );
}

