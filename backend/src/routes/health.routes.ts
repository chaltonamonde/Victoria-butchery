import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  let dbStatus: 'connected' | 'unreachable' = 'unreachable';
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'connected';
  } catch {
    dbStatus = 'unreachable';
  }

  res.status(200).json({
    service: 'victoria-butchery-api',
    status: 'ok',
    db: dbStatus,
    currency: 'KES',
    timezone: 'Africa/Nairobi',
    timestamp: new Date().toISOString(),
  });
});

