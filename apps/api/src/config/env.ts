import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { initCurrency } from './currency';
import { initMailer } from './mailer';
import { initSslcommerz } from './sslcommerz';

/**
 * Load environment variables from `.env` files.
 *
 * Candidates are ordered from the closest to the process cwd up to the repo
 * root, so the root `.env` documented in the README is picked up whether the
 * API is started from `apps/api` or from the repository root. `dotenv` never
 * overrides variables that are already defined, so real environment variables
 * always win and closer files take precedence over farther ones.
 */
export function loadEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '..', '.env'),
    path.resolve(process.cwd(), '..', '..', '.env'),
    path.resolve(__dirname, '../../../../.env'),
  ];

  let loaded = false;

  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    dotenv.config({ path: envPath });
    loaded = true;
  }

  if (!loaded) dotenv.config();

  // Currency is derived from the environment, so resolve it once the files have
  // been read. `loadEnv()` is the single entry point used by the server, the
  // seed scripts, and the test harness, which keeps the active currency
  // consistent everywhere.
  initCurrency();
  initSslcommerz();
  initMailer();
}

export default loadEnv;
