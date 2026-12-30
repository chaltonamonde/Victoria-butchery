import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let dbReachable = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbReachable = true;
  } catch {
    dbReachable = false;
  }

  // Minimal non-identifying response so unauthenticated probes learn nothing about service/DB stack.
  res.status(dbReachable ? 200 : 503).json({
    status: dbReachable ? 'ok' : 'degraded',
  });
});

