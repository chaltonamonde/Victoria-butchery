import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(backendDir, '.env') });

const rawDbUrl = process.env.DIRECT_URL?.trim() || process.env.DATABASE_URL?.trim();
if (!rawDbUrl) {
  console.error('Missing DATABASE_URL or DIRECT_URL for database migration.');
  process.exit(1);
}

let deployUrl = rawDbUrl;
try {
  const parsed = new URL(rawDbUrl);
  // Warn if deploying migrations against a Neon -pooler endpoint without DIRECT_URL
  if (!process.env.DIRECT_URL && parsed.hostname.includes('-pooler')) {
    console.warn(
      'Notice: DIRECT_URL is not set and DATABASE_URL uses a pooled host (-pooler). ' +
        'For best Neon advisory-lock compatibility, set DIRECT_URL to the non-pooled connection string.'
    );
  }
  console.log(`Target database host: ${parsed.host}${parsed.pathname}`);
} catch {
  console.error('Invalid DATABASE_URL / DIRECT_URL format.');
  process.exit(1);
}

const prismaCli = path.join(backendDir, 'node_modules', 'prisma', 'build', 'index.js');
execFileSync('node', [prismaCli, 'migrate', 'deploy'], {
  cwd: backendDir,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: deployUrl },
});

execFileSync('node', [prismaCli, 'migrate', 'status'], {
  cwd: backendDir,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: deployUrl },
});

