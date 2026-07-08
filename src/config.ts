import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';

/**
 * Default production API host. The public API surface is mounted under
 * `/public/v1` on the same host (see resolveBaseUrl).
 */
export const DEFAULT_API_URL = 'https://api.loomta.com';

const CONFIG_DIR = join(homedir(), '.loomta');
const CREDENTIALS_PATH = join(CONFIG_DIR, 'credentials.json');

export interface StoredCredentials {
  apiKey: string;
  apiUrl?: string;
}

function readEnv(name: 'API_KEY' | 'API_URL'): string | undefined {
  return process.env[`LOOMTA_${name}`]?.trim() || undefined;
}

export function hasApiKeyEnv(): boolean {
  return Boolean(readEnv('API_KEY'));
}

/**
 * Resolves the credentials the CLI should use, in priority order:
 *   1. LOOMTA_API_KEY / LOOMTA_API_URL env variables
 *   2. ~/.loomta/credentials.json (written by `loomta auth:login`)
 *
 * Returns null when no API key is available anywhere.
 */
export async function resolveCredentials(): Promise<StoredCredentials | null> {
  const envKey = readEnv('API_KEY');
  if (envKey) {
    return {
      apiKey: envKey,
      apiUrl: readEnv('API_URL'),
    };
  }

  const stored = await readStoredCredentials();
  if (stored?.apiKey) {
    return {
      apiKey: stored.apiKey,
      apiUrl: readEnv('API_URL') || stored.apiUrl,
    };
  }

  return null;
}

/** Normalizes a host into the `/public/v1` base used by every request. */
export function resolveBaseUrl(apiUrl?: string): string {
  const host = (apiUrl || DEFAULT_API_URL).replace(/\/+$/, '');
  return host.endsWith('/public/v1') ? host : `${host}/public/v1`;
}

/**
 * The bare API host (without the `/public/v1` suffix). The device-authorization
 * endpoints live at the host root (`/auth/device/...`), not under the public API.
 */
export function resolveApiHost(apiUrl?: string): string {
  const host = (apiUrl || DEFAULT_API_URL).replace(/\/+$/, '');
  return host.endsWith('/public/v1')
    ? host.slice(0, -'/public/v1'.length)
    : host;
}

export async function readStoredCredentials(): Promise<StoredCredentials | null> {
  try {
    const raw = await readFile(CREDENTIALS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredCredentials>;
    if (typeof parsed.apiKey === 'string' && parsed.apiKey) {
      return {
        apiKey: parsed.apiKey,
        apiUrl: typeof parsed.apiUrl === 'string' ? parsed.apiUrl : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function writeStoredCredentials(
  credentials: StoredCredentials
): Promise<string> {
  await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
  await writeFile(
    CREDENTIALS_PATH,
    `${JSON.stringify(credentials, null, 2)}\n`,
    { mode: 0o600 }
  );
  return CREDENTIALS_PATH;
}

export async function clearStoredCredentials(): Promise<boolean> {
  try {
    await rm(CREDENTIALS_PATH);
    return true;
  } catch {
    return false;
  }
}

export { CREDENTIALS_PATH };
