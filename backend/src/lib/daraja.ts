import type { Request } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { extractRequestMeta, timingSafeEqualStrings } from './sessions.js';

const WEBHOOK_FAIL_WINDOW_MS = 5 * 60 * 1000;
const WEBHOOK_MAX_FAILS_PER_IP = 60;
const DARAJA_HTTP_TIMEOUT_MS = 15_000;
const failedWebhookByIp = new Map<string, { count: number; resetAt: number }>();

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DARAJA_HTTP_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AppError(504, 'DARAJA_TIMEOUT', 'Safaricom Daraja request timed out.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Shared fail-closed M-Pesa Daraja webhook authorization + failed-token flood protection.
 * Keeps public Daraja callbacks reachable for Safaricom while rejecting unauthorized probes.
 */
export function assertMpesaWebhookAuthorized(req: Request): void {
  const { ipAddress } = extractRequestMeta(req);
  const ipKey = ipAddress || 'unknown';
  const now = Date.now();
  const failEntry = failedWebhookByIp.get(ipKey);
  if (failEntry && failEntry.resetAt > now && failEntry.count >= WEBHOOK_MAX_FAILS_PER_IP) {
    throw new AppError(429, 'TOO_MANY_WEBHOOK_FAILURES', 'Too many unauthorized webhook requests.');
  }

  const expected = env.MPESA_CALLBACK_TOKEN?.trim() ?? '';
  if (!expected) {
    if (env.NODE_ENV === 'production' || !env.MPESA_SIMULATOR_ENABLED) {
      throw new AppError(403, 'FORBIDDEN_WEBHOOK', 'Webhook callback token is required.');
    }
    return;
  }

  const headerToken =
    typeof req.headers['x-mpesa-callback-token'] === 'string'
      ? req.headers['x-mpesa-callback-token'].trim()
      : '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const supplied = headerToken || queryToken;

  if (!supplied || !timingSafeEqualStrings(supplied, expected)) {
    if (failedWebhookByIp.size > 1000) {
      for (const [k, v] of failedWebhookByIp.entries()) {
        if (v.resetAt <= now) failedWebhookByIp.delete(k);
      }
    }
    const prev = failedWebhookByIp.get(ipKey);
    const nextCount = prev && prev.resetAt > now ? prev.count + 1 : 1;
    failedWebhookByIp.set(ipKey, {
      count: nextCount,
      resetAt: prev && prev.resetAt > now ? prev.resetAt : now + WEBHOOK_FAIL_WINDOW_MS,
    });
    throw new AppError(403, 'FORBIDDEN_WEBHOOK', 'Invalid M-Pesa webhook token.');
  }
}

export function normalizeKenyanPhone(raw: string): string {
  const digits = raw.replace(/[\s\-()+]/g, '');
  let normalized = digits;

  if (digits.startsWith('0') && digits.length === 10) {
    normalized = `254${digits.slice(1)}`;
  } else if (digits.startsWith('7') && digits.length === 9) {
    normalized = `254${digits}`;
  } else if (digits.startsWith('1') && digits.length === 9) {
    normalized = `254${digits}`;
  }

  if (!/^254[71]\d{8}$/.test(normalized)) {
    throw new AppError(
      400,
      'INVALID_KENYAN_PHONE',
      'Enter a valid Safaricom/Kenyan mobile number (e.g. 0712345678 or 254712345678).'
    );
  }
  return normalized;
}

export function formatDarajaTimestamp(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}${get('month')}${get('day')}${get('hour')}${get('minute')}${get('second')}`;
}

export function buildDarajaPassword(
  shortcode: string,
  passkey: string,
  timestamp: string
): string {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
}

function getDarajaBaseUrl(forceSandbox = false): string {
  if (forceSandbox) return 'https://sandbox.safaricom.co.ke';
  return env.MPESA_ENV === 'production'
    ? 'https://api.safaricom.co.ke'
    : 'https://sandbox.safaricom.co.ke';
}

export interface StkPushInitResult {
  merchantRequestId: string;
  checkoutRequestId: string;
  customerMessage: string;
  simulated: boolean;
}

export async function initiateDarajaStkPush(params: {
  phone254: string;
  amountKes: number;
  accountReference: string;
  transactionDesc: string;
  transactionTypeOverride?: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
  businessShortCodeOverride?: string;
  partyBOverride?: string;
  callbackUrlOverride?: string;
  forceSandbox?: boolean;
}): Promise<StkPushInitResult> {
  if (!Number.isFinite(params.amountKes) || params.amountKes <= 0) {
    throw new AppError(400, 'INVALID_MPESA_AMOUNT', 'M-Pesa STK amount must be a positive number.');
  }
  const hasLiveCreds =
    Boolean(env.MPESA_CONSUMER_KEY) &&
    Boolean(env.MPESA_CONSUMER_SECRET) &&
    Boolean(env.MPESA_PASSKEY);

  const isUnsupportedSandboxBuyGoods =
    Boolean(params.forceSandbox) &&
    params.transactionTypeOverride === 'CustomerBuyGoodsOnline' &&
    (!params.businessShortCodeOverride || params.businessShortCodeOverride === '174379') &&
    env.MPESA_SIMULATOR_ENABLED;

  // When forceSandbox is true and global env is configured for production (or sandbox BuyGoods
  // targets Daraja's PayBill-only 174379 test shortcode), safely use simulator so checkout works cleanly.
  const shouldSimulate =
    !hasLiveCreds ||
    (Boolean(params.forceSandbox) && env.MPESA_ENV === 'production') ||
    isUnsupportedSandboxBuyGoods;

  if (shouldSimulate) {
    if (!env.MPESA_SIMULATOR_ENABLED) {
      throw new AppError(
        503,
        'MPESA_NOT_CONFIGURED',
        'M-Pesa Daraja credentials are missing and simulator mode is disabled.'
      );
    }

    const suffix = `${Date.now().toString(36).toUpperCase()}${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    return {
      merchantRequestId: `VB-MR-${suffix}`,
      checkoutRequestId: `ws_CO_VB_${suffix}`,
      customerMessage: `Simulated STK prompt queued for ${params.phone254} (KSh ${Math.round(
        params.amountKes
      ).toLocaleString()}).`,
      simulated: true,
    };
  }

  const baseUrl = getDarajaBaseUrl(Boolean(params.forceSandbox));
  const basicAuth = Buffer.from(
    `${env.MPESA_CONSUMER_KEY}:${env.MPESA_CONSUMER_SECRET}`
  ).toString('base64');

  const authRes = await fetchWithTimeout(
    `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
    {
      headers: { Authorization: `Basic ${basicAuth}` },
    }
  );
  if (!authRes.ok) {
    throw new AppError(502, 'DARAJA_AUTH_FAILED', 'Failed to obtain Safaricom Daraja OAuth token.');
  }
  const authJson = (await authRes.json().catch(() => ({}))) as { access_token?: string };
  if (!authJson.access_token) {
    throw new AppError(502, 'DARAJA_AUTH_FAILED', 'Missing access_token in Daraja OAuth response.');
  }

  const timestamp = formatDarajaTimestamp();
  const shortCode = params.businessShortCodeOverride || env.MPESA_SHORTCODE;
  const partyB = params.partyBOverride || env.MPESA_PARTY_B || shortCode;
  const txType = params.transactionTypeOverride || env.MPESA_TRANSACTION_TYPE;
  const password = buildDarajaPassword(shortCode, env.MPESA_PASSKEY, timestamp);
  const rawCallbackUrl = params.callbackUrlOverride || env.MPESA_CALLBACK_URL;
  const callbackUrl = env.MPESA_CALLBACK_TOKEN
    ? `${rawCallbackUrl}${rawCallbackUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(env.MPESA_CALLBACK_TOKEN)}`
    : rawCallbackUrl;

  const stkRes = await fetchWithTimeout(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authJson.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: shortCode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: txType,
      Amount: Math.max(1, Math.round(params.amountKes)),
      PartyA: params.phone254,
      PartyB: partyB,
      PhoneNumber: params.phone254,
      CallBackURL: callbackUrl,
      AccountReference: params.accountReference.slice(0, 12),
      TransactionDesc: params.transactionDesc.slice(0, 13),
    }),
  });

  const stkBody = (await stkRes.json().catch(() => ({}))) as {
    MerchantRequestID?: string;
    CheckoutRequestID?: string;
    CustomerMessage?: string;
    errorMessage?: string;
  };

  if (!stkRes.ok || !stkBody.CheckoutRequestID || !stkBody.MerchantRequestID) {
    throw new AppError(
      502,
      'DARAJA_STK_FAILED',
      stkBody.errorMessage || 'Safaricom Daraja rejected the STK Push request.'
    );
  }

  return {
    merchantRequestId: stkBody.MerchantRequestID,
    checkoutRequestId: stkBody.CheckoutRequestID,
    customerMessage: stkBody.CustomerMessage || 'STK Push sent to customer phone.',
    simulated: false,
  };
}

export interface ParsedDarajaCallback {
  checkoutRequestId: string;
  merchantRequestId: string;
  resultCode: number;
  resultDesc: string;
  amountKes?: number;
  mpesaReceiptNumber?: string;
  phoneNumber?: string;
}

export function parseDarajaCallback(body: unknown): ParsedDarajaCallback {
  const stk = (
    body as {
      Body?: {
        stkCallback?: {
          MerchantRequestID?: string;
          CheckoutRequestID?: string;
          ResultCode?: number;
          ResultDesc?: string;
          CallbackMetadata?: {
            Item?: { Name: string; Value?: string | number }[];
          };
        };
      };
    }
  )?.Body?.stkCallback;

  if (!stk || !stk.CheckoutRequestID || typeof stk.ResultCode !== 'number') {
    throw new AppError(400, 'INVALID_DARAJA_CALLBACK', 'Malformed Daraja stkCallback payload.');
  }

  const items = stk.CallbackMetadata?.Item ?? [];
  const findVal = (name: string) => items.find((i) => i.Name === name)?.Value;

  const amountRaw = findVal('Amount');
  const receiptRaw = findVal('MpesaReceiptNumber');
  const phoneRaw = findVal('PhoneNumber');

  let amountKes: number | undefined;
  if (amountRaw !== undefined && amountRaw !== null && String(amountRaw).trim() !== '') {
    const parsedAmount = Number(amountRaw);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      throw new AppError(400, 'INVALID_DARAJA_CALLBACK', 'Invalid callback Amount value.');
    }
    amountKes = Number(parsedAmount.toFixed(2));
  }

  return {
    checkoutRequestId: stk.CheckoutRequestID,
    merchantRequestId: stk.MerchantRequestID ?? '',
    resultCode: stk.ResultCode,
    resultDesc: stk.ResultDesc ?? '',
    amountKes,
    mpesaReceiptNumber: receiptRaw !== undefined ? String(receiptRaw).trim() || undefined : undefined,
    phoneNumber: phoneRaw !== undefined ? String(phoneRaw).trim() || undefined : undefined,
  };
}

export interface StkQueryResult {
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  resultCode: number | null;
  resultDesc: string;
  simulated: boolean;
}

export async function queryDarajaStkPushStatus(
  checkoutRequestId: string,
  options?: { forceSandbox?: boolean; businessShortCodeOverride?: string }
): Promise<StkQueryResult> {
  const hasLiveCreds =
    Boolean(env.MPESA_CONSUMER_KEY) &&
    Boolean(env.MPESA_CONSUMER_SECRET) &&
    Boolean(env.MPESA_PASSKEY);

  if (!hasLiveCreds || (Boolean(options?.forceSandbox) && env.MPESA_ENV === 'production')) {
    if (!env.MPESA_SIMULATOR_ENABLED) {
      throw new AppError(
        503,
        'MPESA_NOT_CONFIGURED',
        'M-Pesa Daraja credentials are missing and simulator mode is disabled.'
      );
    }
    return {
      status: 'PENDING',
      resultCode: null,
      resultDesc: 'Simulated mode: awaiting PIN confirmation or simulator action.',
      simulated: true,
    };
  }

  const baseUrl = getDarajaBaseUrl(Boolean(options?.forceSandbox));
  const basicAuth = Buffer.from(
    `${env.MPESA_CONSUMER_KEY}:${env.MPESA_CONSUMER_SECRET}`
  ).toString('base64');

  const authRes = await fetchWithTimeout(
    `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
    { headers: { Authorization: `Basic ${basicAuth}` } }
  );
  if (!authRes.ok) {
    throw new AppError(502, 'DARAJA_AUTH_FAILED', 'Failed to obtain Safaricom Daraja OAuth token.');
  }
  const authJson = (await authRes.json()) as { access_token?: string };
  if (!authJson.access_token) {
    throw new AppError(502, 'DARAJA_AUTH_FAILED', 'Missing access_token in Daraja OAuth response.');
  }

  const shortCode = options?.businessShortCodeOverride || env.MPESA_SHORTCODE;
  const timestamp = formatDarajaTimestamp();
  const password = buildDarajaPassword(shortCode, env.MPESA_PASSKEY, timestamp);

  const queryRes = await fetchWithTimeout(`${baseUrl}/mpesa/stkpushquery/v1/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authJson.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: shortCode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    }),
  });

  const body = (await queryRes.json().catch(() => ({}))) as {
    ResultCode?: string | number;
    ResultDesc?: string;
    errorCode?: string;
    errorMessage?: string;
  };

  if (body.errorCode === '500.001.1001' || (queryRes.status === 500 && !body.ResultCode)) {
    return {
      status: 'PENDING',
      resultCode: null,
      resultDesc: body.errorMessage || 'Transaction is still being processed by M-Pesa.',
      simulated: false,
    };
  }

  if (body.ResultCode === undefined || body.ResultCode === null || body.ResultCode === '') {
    if (!queryRes.ok) {
      throw new AppError(
        502,
        'DARAJA_QUERY_FAILED',
        body.errorMessage || 'Safaricom Daraja stkpushquery failed.'
      );
    }
    return {
      status: 'PENDING',
      resultCode: null,
      resultDesc: body.ResultDesc || 'Awaiting final confirmation.',
      simulated: false,
    };
  }

  const parsedCode = Number(body.ResultCode);
  if (!Number.isFinite(parsedCode)) {
    return {
      status: 'PENDING',
      resultCode: null,
      resultDesc: body.ResultDesc || 'Awaiting final confirmation.',
      simulated: false,
    };
  }
  return {
    status: parsedCode === 0 ? 'COMPLETED' : 'FAILED',
    resultCode: parsedCode,
    resultDesc:
      body.ResultDesc || (parsedCode === 0 ? 'The service request is processed successfully.' : 'Failed'),
    simulated: false,
  };
}

export interface ParsedDarajaC2bPayload {
  transId: string;
  transTime: string;
  transAmount: number;
  businessShortCode: string;
  billRefNumber: string;
  msisdn: string;
  payerName: string;
}

export function parseDarajaC2bConfirmation(body: unknown): ParsedDarajaC2bPayload {
  const b = (body ?? {}) as Record<string, unknown>;
  const transId = typeof b.TransID === 'string' ? b.TransID.trim() : '';
  const transAmount = Number(b.TransAmount);
  if (!transId || !Number.isFinite(transAmount) || transAmount <= 0) {
    throw new AppError(
      400,
      'INVALID_C2B_PAYLOAD',
      'Malformed Daraja C2B confirmation payload (TransID and positive TransAmount required).'
    );
  }

  const nameParts = [b.FirstName, b.MiddleName, b.LastName]
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .map((x) => x.trim());

  return {
    transId,
    transTime: String(b.TransTime ?? formatDarajaTimestamp()),
    transAmount: Number(transAmount.toFixed(2)),
    businessShortCode: String(b.BusinessShortCode ?? env.MPESA_SHORTCODE),
    billRefNumber: String(b.BillRefNumber ?? '').trim() || 'UNSPECIFIED',
    msisdn: String(b.MSISDN ?? '').trim() || 'UNKNOWN',
    payerName: nameParts.join(' ') || String(b.BillRefNumber ?? 'M-Pesa Paybill Payer'),
  };
}


