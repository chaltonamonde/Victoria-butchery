export type ScaleProtocolId =
  | 'MANUAL_ONLY'
  | 'SERIAL_CAS'
  | 'SERIAL_TOLEDO'
  | 'SERIAL_YAOHUA'
  | 'SERIAL_GENERIC_ASCII'
  | 'BARCODE_EAN13_WEIGHT'
  | 'SIMULATOR';

export interface ScaleReading {
  grossKg: number;
  stable: boolean;
  rawFrame: string;
  protocol: ScaleProtocolId;
  timestampMs: number;
}

export interface ParsedWeightBarcode {
  prefix: string;
  pluCode: string;
  weightKg: number;
  rawBarcode: string;
}

export const SCALE_PROTOCOL_OPTIONS: Array<{
  id: ScaleProtocolId;
  label: string;
  shortLabel: string;
  description: string;
  defaultBaudRate: number;
}> = [
  {
    id: 'SIMULATOR',
    label: 'Built-in Counter Scale Simulator + Manual Backup',
    shortLabel: 'Scale Simulator',
    description: 'Test live weighing without hardware plugged in; switch to USB/Serial anytime.',
    defaultBaudRate: 9600,
  },
  {
    id: 'SERIAL_CAS',
    label: 'CAS Serial Retail Scale (PR-II / ER-Plus / SW-II)',
    shortLabel: 'CAS Serial (USB/RS-232)',
    description: 'Reads CAS continuous ASCII frames (ST,GS,+ 001.450kg) via Chrome Web Serial.',
    defaultBaudRate: 9600,
  },
  {
    id: 'SERIAL_TOLEDO',
    label: 'Mettler-Toledo / Avery Berkel Serial Scale',
    shortLabel: 'Toledo / Avery Serial',
    description: 'Reads SICS / Toledo status frames (S S 1.350 kg) via Chrome Web Serial.',
    defaultBaudRate: 9600,
  },
  {
    id: 'SERIAL_YAOHUA',
    label: 'Yaohua XK3190 Platform / Carcass Scale',
    shortLabel: 'Yaohua XK3190 Serial',
    description: 'Supports both reversed (=054.100) and standard ASCII Yaohua serial frames.',
    defaultBaudRate: 9600,
  },
  {
    id: 'SERIAL_GENERIC_ASCII',
    label: 'Generic RS-232 / USB ASCII Scale',
    shortLabel: 'Generic Serial Scale',
    description: 'Auto-extracts numeric weight in kg, g, or lb from standard serial scales.',
    defaultBaudRate: 9600,
  },
  {
    id: 'BARCODE_EAN13_WEIGHT',
    label: 'Weight-Barcode Label Scale (Rongta / ACLAS / Digi)',
    shortLabel: 'Barcode Scale (EAN-13)',
    description: 'Scans 13-digit weight stickers (prefix 20/21/22 + PLU + grams) via USB scanner.',
    defaultBaudRate: 9600,
  },
  {
    id: 'MANUAL_ONLY',
    label: 'Manual Weight Entry Only',
    shortLabel: 'Manual Backup',
    description: 'Salesperson reads standalone scale display and types weight into POS.',
    defaultBaudRate: 9600,
  },
];

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function normalizeUnitToKg(value: number, unitRaw: string | undefined): number {
  const u = (unitRaw ?? 'kg').trim().toLowerCase();
  if (u === 'g' || u === 'gm' || u === 'gr') return round3(value / 1000);
  if (u === 'lb' || u === 'lbs') return round3(value * 0.45359237);
  if (u === 'oz') return round3(value * 0.0283495);
  return round3(value);
}

function stripControlChars(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    out += code < 32 || code === 127 ? ' ' : raw[i];
  }
  return out.trim();
}

/**
 * Pure frame parser supporting CAS, Toledo/Avery, Yaohua XK3190, and generic RS-232 ASCII scales.
 */
export function parseScaleSerialFrame(
  rawLine: string,
  protocol: ScaleProtocolId
): ScaleReading | null {
  const cleaned = stripControlChars(rawLine);
  if (!cleaned) return null;

  const now = Date.now();

  // 1. CAS format: "ST,GS,+ 001.450kg" or "US,NT,-000.200 kg"
  if (protocol === 'SERIAL_CAS') {
    const casMatch = /(ST|US|OL)\s*,\s*(GS|NT)\s*,\s*([+-]?)\s*(\d+(?:\.\d+)?)\s*(kg|g|lb)?/i.exec(
      cleaned
    );
    if (casMatch) {
      const stable = casMatch[1].toUpperCase() === 'ST';
      const sign = casMatch[3] === '-' ? -1 : 1;
      const numeric = Number(casMatch[4]) * sign;
      if (!Number.isNaN(numeric)) {
        return {
          grossKg: Math.max(0, normalizeUnitToKg(numeric, casMatch[5])),
          stable,
          rawFrame: cleaned,
          protocol,
          timestampMs: now,
        };
      }
    }
  }

  // 2. Toledo / Mettler SICS format: "S S     1.350 kg" or "S D     1.350 kg"
  if (protocol === 'SERIAL_TOLEDO') {
    const tolMatch = /S\s+(S|D)\s+([+-]?\d+(?:\.\d+)?)\s*(kg|g|lb)?/i.exec(cleaned);
    if (tolMatch) {
      const stable = tolMatch[1].toUpperCase() === 'S';
      const numeric = Number(tolMatch[2]);
      if (!Number.isNaN(numeric)) {
        return {
          grossKg: Math.max(0, normalizeUnitToKg(numeric, tolMatch[3])),
          stable,
          rawFrame: cleaned,
          protocol,
          timestampMs: now,
        };
      }
    }
  }

  // 3. Yaohua XK3190 reversed stream: "=054.100" -> reversed "001.450" = 1.450 kg
  if (protocol === 'SERIAL_YAOHUA') {
    const revMatch = /=(\d{1,4}\.\d{1,3})/.exec(cleaned);
    if (revMatch) {
      const reversed = revMatch[1].split('').reverse().join('');
      const numeric = Number(reversed);
      if (!Number.isNaN(numeric)) {
        return {
          grossKg: Math.max(0, round3(numeric)),
          stable: true,
          rawFrame: cleaned,
          protocol,
          timestampMs: now,
        };
      }
    }
  }

  // 4. Generic fallback ASCII numeric extraction (e.g., "+1.450 kg", "WT: 850 g", "wn002.300kg")
  const genericMatch = /([+-]?\d+(?:\.\d+)?)\s*(kg|g|gm|lb|lbs|oz)?/i.exec(cleaned);
  if (!genericMatch) return null;
  const numeric = Number(genericMatch[1]);
  if (Number.isNaN(numeric)) return null;
  const unstableHint = /\b(US|UNSTABLE|DYN|MOV)\b/i.test(cleaned);
  return {
    grossKg: Math.max(0, normalizeUnitToKg(numeric, genericMatch[2])),
    stable: !unstableHint,
    rawFrame: cleaned,
    protocol,
    timestampMs: now,
  };
}

/**
 * Parses Kenyan/international EAN-13 weight-embedded barcodes printed by Rongta/ACLAS/Digi scales:
 * Format: [20|21|22|23|24|25|26|27|28|29] [PPPPP 5-digit PLU] [WWWWW 5-digit weight in grams] [C check digit]
 */
export function parseWeightBarcode(raw: string): ParsedWeightBarcode | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 13) return null;
  const prefix = digits.slice(0, 2);
  if (!/^2[0-9]$/.test(prefix)) return null;

  const pluCode = digits.slice(2, 7);
  const weightGrams = Number(digits.slice(7, 12));
  if (Number.isNaN(weightGrams) || weightGrams <= 0) return null;

  return {
    prefix,
    pluCode,
    weightKg: round3(weightGrams / 1000),
    rawBarcode: digits,
  };
}

// Minimal browser Web Serial API typings (safe even on non-Chromium browsers)
interface WebSerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
}

interface NavigatorWithSerial {
  serial?: {
    requestPort: () => Promise<WebSerialPortLike>;
  };
}

export function isWebSerialSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean((navigator as unknown as NavigatorWithSerial).serial?.requestPort)
  );
}

export interface SerialScaleHandle {
  disconnect: () => Promise<void>;
}

export async function connectWebSerialScale(options: {
  protocol: ScaleProtocolId;
  baudRate?: number;
  onReading: (reading: ScaleReading) => void;
  onError: (message: string) => void;
}): Promise<SerialScaleHandle> {
  const nav = navigator as unknown as NavigatorWithSerial;
  if (!nav.serial?.requestPort) {
    throw new Error(
      'Web Serial is supported in Chrome or Edge on desktop. Use Simulator, Barcode Scanner, or Manual Weight Backup on this device.'
    );
  }

  const port = await nav.serial.requestPort();
  await port.open({ baudRate: options.baudRate ?? 9600 });

  let active = true;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const decoder = new TextDecoder();
  let buffer = '';

  const readLoop = async () => {
    if (!port.readable) return;
    reader = port.readable.getReader();
    try {
      while (active) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split(/\r\n|\n|\r/);
          buffer = parts.pop() ?? '';
          for (const line of parts) {
            const parsed = parseScaleSerialFrame(line, options.protocol);
            if (parsed) {
              options.onReading(parsed);
            }
          }
        }
      }
    } catch (err) {
      if (active) {
        options.onError(
          err instanceof Error ? err.message : 'Digital scale serial connection lost. Switched to manual backup.'
        );
      }
    } finally {
      try {
        reader?.releaseLock();
      } catch {
        // ignore lock release error on closed stream
      }
    }
  };

  void readLoop();

  return {
    disconnect: async () => {
      active = false;
      try {
        await reader?.cancel();
      } catch {
        // ignore cancel error
      }
      try {
        await port.close();
      } catch {
        // ignore close error
      }
    },
  };
}
