import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { createCsrfMiddleware } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { approvalsRouter } from './routes/approvals.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { bootstrapRouter } from './routes/bootstrap.routes.js';
import { butcheryRouter } from './routes/butchery.routes.js';
import { catalogRouter } from './routes/catalog.routes.js';
import { customersRouter } from './routes/customers.routes.js';
import { deliveriesRouter } from './routes/deliveries.routes.js';
import { financeRouter } from './routes/finance.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { mpesaRouter } from './routes/mpesa.routes.js';
import { ordersRouter } from './routes/orders.routes.js';
import { paymentsRouter } from './routes/payments.routes.js';
import { processingRouter } from './routes/processing.routes.js';
import { purchasesRouter } from './routes/purchases.routes.js';
import { reportsRouter } from './routes/reports.routes.js';
import { stockRouter } from './routes/stock.routes.js';
import { storeRouter } from './routes/store.routes.js';
import { usersRouter } from './routes/users.routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const configuredOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const vercelOrigins = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .filter((host): host is string => Boolean(host))
    .map((host) => (host.startsWith('http') ? host : `https://${host}`));
  const allowedOrigins = new Set([...configuredOrigins, ...vercelOrigins]);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));
  app.use(createCsrfMiddleware(allowedOrigins));

  app.use('/api', healthRouter);
  app.use('/api', bootstrapRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/catalog', catalogRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/stock', stockRouter);
  app.use('/api/store', storeRouter);
  app.use('/api/processing', processingRouter);
  app.use('/api/purchases', purchasesRouter);
  app.use('/api/deliveries', deliveriesRouter);
  app.use('/api/customers', customersRouter);
  app.use('/api/payments', mpesaRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/finance', financeRouter);
  app.use('/api/approvals', approvalsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/butchery', butcheryRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
