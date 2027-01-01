import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { createCsrfMiddleware, mountSecuredRouter } from './middleware/auth.js';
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
import { invoicesRouter } from './routes/invoices.routes.js';
import { ordersRouter } from './routes/orders.routes.js';
import { paymentsRouter } from './routes/payments.routes.js';
import { processingRouter } from './routes/processing.routes.js';
import { purchasesRouter } from './routes/purchases.routes.js';
import { reportsRouter } from './routes/reports.routes.js';
import { stockRouter } from './routes/stock.routes.js';
import { storeRouter } from './routes/store.routes.js';
import { suppliesCatalogRouter } from './routes/supplies.catalog.routes.js';
import { suppliesWorkflowRouter } from './routes/supplies.workflow.routes.js';
import { usersRouter } from './routes/users.routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const configuredOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter((o) => {
      if (!o) return false;
      // Never allow localhost origins in production CORS allowlist
      if (env.NODE_ENV === 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(o)) {
        return false;
      }
      return true;
    });
  const vercelOrigins = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .filter((host): host is string => Boolean(host))
    .map((host) => (host.startsWith('http') ? host : `https://${host}`));
  const allowedOrigins = new Set([...configuredOrigins, ...vercelOrigins]);

  app.use(
    helmet({
      frameguard: { action: 'deny' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );
  app.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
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

  mountSecuredRouter(app, '/api', healthRouter);
  mountSecuredRouter(app, '/api', bootstrapRouter);
  mountSecuredRouter(app, '/api/auth', authRouter);
  mountSecuredRouter(app, '/api/users', usersRouter);
  mountSecuredRouter(app, '/api/catalog', catalogRouter);
  mountSecuredRouter(app, '/api/orders', ordersRouter);
  mountSecuredRouter(app, '/api/invoices', invoicesRouter);
  mountSecuredRouter(app, '/api/stock', stockRouter);
  mountSecuredRouter(app, '/api/store', storeRouter);
  mountSecuredRouter(app, '/api/processing', processingRouter);
  mountSecuredRouter(app, '/api/purchases', purchasesRouter);
  mountSecuredRouter(app, '/api/deliveries', deliveriesRouter);
  mountSecuredRouter(app, '/api/customers', customersRouter);
  mountSecuredRouter(app, '/api/payments', mpesaRouter);
  mountSecuredRouter(app, '/api/payments', paymentsRouter);
  mountSecuredRouter(app, '/api/finance', financeRouter);
  mountSecuredRouter(app, '/api/approvals', approvalsRouter);
  mountSecuredRouter(app, '/api/reports', reportsRouter);
  mountSecuredRouter(app, '/api/supplies', suppliesCatalogRouter);
  mountSecuredRouter(app, '/api/supplies', suppliesWorkflowRouter);
  mountSecuredRouter(app, '/api/butchery', butcheryRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
