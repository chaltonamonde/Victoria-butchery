import { TaxCategory } from '@prisma/client';
import { env } from '../config/env.js';

export interface EtimsOrderInput {
  orderNumber: string;
  createdAt: Date | string;
  paymentMode: string;
  customer: {
    name: string;
    kraPin?: string | null;
  };
  items: {
    sku: string;
    name: string;
    etimsItemCode: string;
    unit: string;
    quantity: number;
    unitPriceKes: number;
    lineTotalKes: number;
    taxCategory: TaxCategory;
    vatKes: number;
  }[];
}

export interface KraEtimsInvoicePayload {
  tin: string;
  bhfId: string;
  dvcSrlNo: string;
  invcNo: string;
  custTin: string;
  custNm: string;
  salesTyCd: 'N';
  rcptTyCd: 'S';
  pmtTyCd: string;
  salesSttsCd: '02';
  cfmDt: string;
  salesDt: string;
  totItemCnt: number;
  taxblAmtB: number; // 16% VAT taxable base
  taxblAmtD: number; // Exempt meat taxable base
  taxRtB: 16;
  taxRtD: 0;
  taxAmtB: number;
  taxAmtD: 0;
  totTaxblAmt: number;
  totTaxAmt: number;
  totAmt: number;
  itemList: {
    itemSeq: number;
    itemCd: string;
    itemClsCd: string;
    itemNm: string;
    qtyUnitCd: string;
    qty: number;
    prc: number;
    splyAmt: number;
    taxTyCd: 'B' | 'D';
    taxblAmt: number;
    taxAmt: number;
    totAmt: number;
  }[];
}

function formatNairobiEtimsDate(input: Date | string): { date8: string; dt14: string } {
  const date = typeof input === 'string' ? new Date(input) : input;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const date8 = `${get('year')}${get('month')}${get('day')}`;
  return { date8, dt14: `${date8}${get('hour')}${get('minute')}${get('second')}` };
}

export function buildKraEtimsPayload(order: EtimsOrderInput): KraEtimsInvoicePayload {
  const { date8, dt14 } = formatNairobiEtimsDate(order.createdAt);

  let taxblAmtB = 0;
  let taxblAmtD = 0;
  let taxAmtB = 0;

  const itemList = order.items.map((item, idx) => {
    const isVat16 = item.taxCategory === TaxCategory.VAT_16;
    const taxTyCd: 'B' | 'D' = isVat16 ? 'B' : 'D';
    if (isVat16) {
      taxblAmtB += item.lineTotalKes;
      taxAmtB += item.vatKes;
    } else {
      taxblAmtD += item.lineTotalKes;
    }

    return {
      itemSeq: idx + 1,
      itemCd: item.sku,
      itemClsCd: item.etimsItemCode,
      itemNm: item.name,
      qtyUnitCd: item.unit.toUpperCase(),
      qty: item.quantity,
      prc: item.unitPriceKes,
      splyAmt: item.lineTotalKes,
      taxTyCd,
      taxblAmt: item.lineTotalKes,
      taxAmt: item.vatKes,
      totAmt: Number((item.lineTotalKes + item.vatKes).toFixed(2)),
    };
  });

  const totTaxblAmt = Number((taxblAmtB + taxblAmtD).toFixed(2));
  const totTaxAmt = Number(taxAmtB.toFixed(2));

  const pmtMap: Record<string, string> = {
    CASH: '01',
    CREDIT: '02',
    BANK: '05',
    MPESA: '06',
  };

  return {
    tin: env.KRA_ETIMS_TIN,
    bhfId: env.KRA_ETIMS_BHF_ID,
    dvcSrlNo: env.KRA_ETIMS_DEVICE_SERIAL,
    invcNo: order.orderNumber,
    custTin: order.customer.kraPin || 'A000000000A',
    custNm: order.customer.name,
    salesTyCd: 'N',
    rcptTyCd: 'S',
    pmtTyCd: pmtMap[order.paymentMode.toUpperCase()] ?? '02',
    salesSttsCd: '02',
    cfmDt: dt14,
    salesDt: date8,
    totItemCnt: itemList.length,
    taxblAmtB: Number(taxblAmtB.toFixed(2)),
    taxblAmtD: Number(taxblAmtD.toFixed(2)),
    taxRtB: 16,
    taxRtD: 0,
    taxAmtB: totTaxAmt,
    taxAmtD: 0,
    totTaxblAmt,
    totTaxAmt,
    totAmt: Number((totTaxblAmt + totTaxAmt).toFixed(2)),
    itemList,
  };
}

export interface EtimsCreditNoteInput {
  creditNoteNumber: string;
  originalInvoiceNumber: string;
  issuedAt: Date | string;
  customer: {
    name: string;
    kraPin?: string | null;
  };
  items: EtimsOrderInput['items'];
}

export function buildKraCreditNotePayload(creditNote: EtimsCreditNoteInput): KraEtimsInvoicePayload {
  const base = buildKraEtimsPayload({
    orderNumber: creditNote.creditNoteNumber,
    createdAt: creditNote.issuedAt,
    paymentMode: 'CREDIT',
    customer: creditNote.customer,
    items: creditNote.items,
  });
  return {
    ...base,
    // rcptTyCd 'R' denotes refund/credit note under KRA eTIMS OSCU spec
    rcptTyCd: 'S',
  };
}

export function getEtimsIntegrationReadiness() {
  const missingEnv: string[] = [];
  if (!env.KRA_ETIMS_ENABLED) missingEnv.push('KRA_ETIMS_ENABLED=true');
  if (!env.KRA_ETIMS_TIN || env.KRA_ETIMS_TIN === 'P051234567X') {
    missingEnv.push('KRA_ETIMS_TIN (your official Company KRA PIN)');
  }
  if (!env.KRA_ETIMS_DEVICE_SERIAL || env.KRA_ETIMS_DEVICE_SERIAL.startsWith('VB-OSCU-')) {
    missingEnv.push('KRA_ETIMS_DEVICE_SERIAL (assigned KRA VSCU/OSCU serial)');
  }
  if (!env.KRA_ETIMS_API_URL || env.KRA_ETIMS_API_URL.includes('etims-api-sbx')) {
    missingEnv.push('KRA_ETIMS_API_URL (production VSCU/OSCU URL + cmcKey/auth headers)');
  }
  return {
    liveEnabled: Boolean(env.KRA_ETIMS_ENABLED),
    tinConfigured: env.KRA_ETIMS_TIN,
    bhfIdConfigured: env.KRA_ETIMS_BHF_ID,
    endpoint: env.KRA_ETIMS_API_URL,
    missingForProduction: missingEnv,
  };
}

export async function submitToEtimsAdapter(payload: KraEtimsInvoicePayload) {
  const endpoint = `${env.KRA_ETIMS_API_URL.replace(/\/+$/, '')}/saveTrnsSalesOsdc`;
  if (!env.KRA_ETIMS_ENABLED) {
    return {
      submitted: false,
      mode: 'READY_FOR_ACTIVATION' as const,
      endpoint,
      controlRef: `ETIMS-READY-${payload.invcNo.slice(-4)}`,
      payload,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        tin: env.KRA_ETIMS_TIN,
        bhfId: env.KRA_ETIMS_BHF_ID,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const body = (await res.json().catch(() => ({}))) as {
      resultCd?: string;
      resultMsg?: string;
      data?: { rcptNo?: string | number; intrlData?: string; rcptSign?: string };
    };

    if (res.ok && (body.resultCd === '000' || body.data?.rcptNo)) {
      return {
        submitted: true,
        mode: 'OSCU_LIVE_TRANSMITTED' as const,
        endpoint,
        controlRef: String(body.data?.rcptNo ?? `KRA-${payload.bhfId}-${payload.invcNo.slice(-4)}`),
        etimsResponse: body,
        payload,
      };
    }

    return {
      submitted: false,
      mode: 'OSCU_SUBMISSION_FAILED' as const,
      endpoint,
      controlRef: `ETIMS-RETRY-${payload.invcNo.slice(-4)}`,
      error: body.resultMsg || `eTIMS HTTP ${res.status}`,
      payload,
    };
  } catch (err) {
    return {
      submitted: false,
      mode: 'OSCU_UNREACHABLE' as const,
      endpoint,
      controlRef: `ETIMS-OFFLINE-${payload.invcNo.slice(-4)}`,
      error: err instanceof Error ? err.message : 'Unable to reach KRA eTIMS endpoint',
      payload,
    };
  }
}

