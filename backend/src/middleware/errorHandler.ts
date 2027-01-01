import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, 'NOT_FOUND', 'Not found.'));
}

const VALIDATION_FIELD_LABELS: Record<string, string> = {
  customerId: 'Customer',
  branchId: 'Dispatch Branch',
  deliveryDate: 'Delivery Date',
  paymentMode: 'Payment Mode',
  lines: 'Order Items',
  productId: 'Product',
  quantityUnits: 'Quantity',
  unitPriceKes: 'Price per kg',
  standardCostPerKg: 'Standard Cost',
  tierPrices: 'Tier Prices',
  creditLimitKes: 'Credit Limit',
  paymentTermsDays: 'Credit Days',
  tier: 'Customer Tier',
  customerType: 'Customer Type',
  contactPerson: 'Contact Person',
  deliveryAddress: 'Delivery Address',
  city: 'Location',
  location: 'Location',
  phone: 'Phone',
  email: 'Email',
  username: 'Login Username',
  name: 'Name',
  notes: 'Notes',
  reason: 'Reason',
  receivedWeightKg: 'Received Quantity (kg)',
  acceptedKg: 'Accepted Quantity (kg)',
  rejectedKg: 'Rejected Quantity (kg)',
  receivedDate: 'Delivery Date',
  deliveryNoteNumber: 'Delivery Note Number',
  condition: 'Delivery Condition',
  conditionNotes: 'Condition Notes',
  supplierInvoiceRef: 'Supplier Invoice Number',
  amountKes: 'Amount (KSh)',
  paymentReference: 'Payment Reference',
  paymentDate: 'Payment Date',
  paymentMethod: 'Payment Method',
  categoryId: 'Category',
  unit: 'Unit of Measure',
  reorderLevel: 'Reorder Level',
  openingQty: 'Opening Quantity',
  branch: 'Branch',
  exactLocation: 'Exact Location',
  suppliesWhat: 'What They Supply',
  recipientName: 'Issued To (Recipient)',
  department: 'Department',
  issueDate: 'Issue Date',
  litres: 'Litres',
  pricePerLitreKes: 'Price per Litre (KSh)',
  vehicleOrMachine: 'Vehicle or Machine',
  stationName: 'Fuel Station',
  fuelledByName: 'Who Fuelled',
  faultDescription: 'Fault Description',
  equipmentId: 'Equipment',
  vendorId: 'Supplier / Place',
  receiptNumber: 'Receipt Number',
  sourceAccountId: 'Company Account',
};

function formatZodIssuePath(path: PropertyKey[]): string {
  if (path.length === 0) return 'Request';
  const parts: string[] = [];
  for (const segment of path) {
    if (typeof segment === 'number') {
      if (parts.length > 0 && parts[parts.length - 1] === 'Order Items') {
        parts[parts.length - 1] = `Line ${segment + 1}`;
      } else {
        parts.push(`#${segment + 1}`);
      }
    } else {
      const key = String(segment);
      parts.push(VALIDATION_FIELD_LABELS[key] ?? key);
    }
  }
  return parts.join(' ');
}

function formatZodValidationMessage(err: ZodError): string {
  const seen = new Set<string>();
  const summaryParts: string[] = [];

  for (const issue of err.issues) {
    const label = formatZodIssuePath(issue.path);
    const reason =
      issue.code === 'too_small' && 'origin' in issue && issue.origin === 'string'
        ? 'is required (cannot be blank)'
        : issue.code === 'too_small' && 'origin' in issue && issue.origin === 'array'
          ? 'must contain at least 1 entry'
          : issue.code === 'too_small' &&
            'origin' in issue &&
            issue.origin === 'number' &&
            'minimum' in issue &&
            Number(issue.minimum) <= 0
            ? 'must be greater than 0'
            : issue.message;
    const entry = `${label}: ${reason}`;
    if (!seen.has(entry)) {
      seen.add(entry);
      summaryParts.push(entry);
    }
    if (summaryParts.length >= 3) break;
  }

  return summaryParts.length > 0
    ? `Request validation failed — Fix ${summaryParts.join('; ')}`
    : 'Request validation failed';
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: formatZodValidationMessage(err),
        details: err.flatten().fieldErrors,
      },
    });
    return;
  }

  // Handle Prisma unique / FK / length / not-found error codes cleanly without hard crash
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code: unknown }).code);
    if (code === 'P2002') {
      res.status(409).json({
        error: {
          code: 'DUPLICATE_RECORD',
          message: 'A record with that unique value or reference code already exists.',
        },
      });
      return;
    }
    if (code === 'P2003') {
      res.status(400).json({
        error: {
          code: 'INVALID_REFERENCE',
          message: 'Referenced branch, customer, product, supplier, or cold room does not exist.',
        },
      });
      return;
    }
    if (code === 'P2000') {
      res.status(400).json({
        error: {
          code: 'VALUE_TOO_LONG',
          message: 'One or more input fields exceed the allowed database column length.',
        },
      });
      return;
    }
    if (code === 'P2004' || code === '23514') {
      res.status(409).json({
        error: {
          code: 'CONSTRAINT_VIOLATION',
          message: 'Stock or financial balance constraint prevented an invalid state (e.g. negative stock or over-reservation).',
        },
      });
      return;
    }
    if (code === 'P2025') {
      res.status(404).json({
        error: {
          code: 'RECORD_NOT_FOUND',
          message: 'Requested record could not be found.',
        },
      });
      return;
    }
    if (code === 'P1001' || code === 'P1002' || code === 'P1017' || code === 'P2024') {
      res.status(503).json({
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database is waking up or reconnecting. Please retry in a moment.',
        },
      });
      return;
    }
  }

  if (env.NODE_ENV !== 'test') {
    console.error('Unhandled error:', err);
  }

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message:
        env.NODE_ENV === 'production'
          ? 'An unexpected error occurred.'
          : err instanceof Error
            ? err.message
            : 'Internal error',
    },
  });
}

