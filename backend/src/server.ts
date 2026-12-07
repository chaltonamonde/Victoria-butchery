import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';

const app = createApp();

// Vercel manages HTTP listeners in serverless/Fluid Compute via default export.
if (!process.env.VERCEL) {
  const server = app.listen(env.PORT, () => {
    console.log(
      `Victoria Butchery API listening on http://localhost:${env.PORT} (${env.NODE_ENV}, Africa/Nairobi)`
    );
  });

  async function shutdown(signal: string) {
    console.log(`Received ${signal}; closing server and PostgreSQL pool...`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

export default app;

