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
        message: 'Request validation failed',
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

