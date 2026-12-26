import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

// Load local overrides first, then fallback to .env
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const rawPort = Number.parseInt(process.env.PORT ?? '3000', 10);
export const PORT = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 3000;

export const NODE_ENV = process.env.NODE_ENV ?? 'development';

const envDbPath = (process.env.SQLITE_DB_PATH ?? '').trim();
export const SQLITE_DB_PATH = envDbPath
  ? path.resolve(process.cwd(), envDbPath)
  : path.resolve(process.cwd(), 'data', 'ai-quota-hub.db');

const rawEncryptionKey = (process.env.ENCRYPTION_KEY ?? '').trim();
export const ENCRYPTION_KEY_CONFIGURED = rawEncryptionKey.length > 0;

function deriveEncryptionKey(raw: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  const b64 = Buffer.from(raw, 'base64');
  if (b64.length === 32 && b64.toString('base64').replace(/=+$/, '') === raw.replace(/=+$/, '')) {
    return b64;
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

// Derive a stable 32-byte key from ENCRYPTION_KEY when configured.
// Otherwise use an ephemeral in-memory random key for the current process session.
const sessionEncryptionKey: Buffer = ENCRYPTION_KEY_CONFIGURED
  ? deriveEncryptionKey(rawEncryptionKey)
  : crypto.randomBytes(32);

export function getEncryptionKeyBuffer(): Buffer {
  return sessionEncryptionKey;
}
