import { spawn } from 'node:child_process';
import type { Command } from 'commander';
import { LoomtaApiClient } from '../api.js';
import {
  CREDENTIALS_PATH,
  clearStoredCredentials,
  hasApiKeyEnv,
  resolveApiHost,
  resolveCredentials,
  writeStoredCredentials,
} from '../config.js';
import { CliError, failAndExit, printJson } from '../output.js';

interface DeviceStartResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  interval: number;
  expires_in: number;
}

type DeviceTokenResponse =
  | { status: 'approved'; api_key: string }
  | { error: string };

export function registerAuthCommands(program: Command): void {
  const auth = program.command('auth').description('Authentication commands');

  auth
    .command('login')
    .description(
      'Log in via the browser (device flow), or pass --api-key for non-interactive use'
    )
    .option(
      '--api-key <key>',
      'A loomta_sk_… API key for non-interactive/CI use (skips the browser flow)'
    )
    .option('--no-browser', "Don't try to open a browser; print the URL instead")
    .option(
      '--api-url <url>',
      'Override the API host (defaults to https://api.loomta.com)'
    )
    .action(
      async (options: {
        apiKey?: string;
        browser?: boolean;
        apiUrl?: string;
      }) => {
        try {
          if (options.apiKey) {
            await loginWithApiKey(options.apiKey, options.apiUrl);
            return;
          }
          await loginWithDeviceFlow({
            apiUrl: options.apiUrl,
            openBrowserAllowed: options.browser !== false,
          });
        } catch (error) {
          failAndExit(error);
        }
      }
    );

  auth
    .command('status')
    .description('Check whether the stored credentials are valid')
    .action(async () => {
      try {
        const credentials = await resolveCredentials();
        if (!credentials) {
          throw new CliError(
            'Not authenticated. Run `loomta auth:login` or set LOOMTA_API_KEY.',
            'not_authenticated'
          );
        }

        const client = await LoomtaApiClient.create();
        const platforms = await client.get<{ platforms: unknown[] }>('/platforms');
        printJson({
          status: 'authenticated',
          source: hasApiKeyEnv() ? 'env' : 'file',
          connectedPlatforms: platforms.platforms.length,
        });
      } catch (error) {
        failAndExit(error);
      }
    });

  auth
    .command('logout')
    .description('Remove stored credentials')
    .action(async () => {
      try {
        const removed = await clearStoredCredentials();
        printJson({
          status: removed ? 'logged_out' : 'no_stored_credentials',
          credentialsPath: CREDENTIALS_PATH,
        });
      } catch (error) {
        failAndExit(error);
      }
    });
}

async function loginWithApiKey(apiKey: string, apiUrl?: string): Promise<void> {
  // Validate the key by hitting an authenticated endpoint before saving it.
  const client = await LoomtaApiClient.create({ apiKey, apiUrl });
  await client.get('/platforms');

  const path = await writeStoredCredentials({ apiKey, apiUrl });
  printJson({ status: 'authenticated', method: 'api_key', credentialsPath: path });
}

async function loginWithDeviceFlow(input: {
  apiUrl?: string;
  openBrowserAllowed: boolean;
}): Promise<void> {
  const host = resolveApiHost(input.apiUrl);
  const start = await postJson<DeviceStartResponse>(
    `${host}/auth/device/start`,
    {}
  );

  progress('');
  progress(`  Confirmation code: ${start.user_code}`);
  const opened =
    input.openBrowserAllowed && openBrowser(start.verification_uri_complete);
  if (opened) {
    progress(`  Opening browser to: ${start.verification_uri_complete}`);
  } else {
    progress('  To authorize, open this URL on any device:');
    progress(`    ${start.verification_uri}`);
    progress(`  and enter the code: ${start.user_code}`);
  }
  progress('  Waiting for authorization...');
  progress('');

  const apiKey = await pollForApiKey(host, start);

  const path = await writeStoredCredentials({ apiKey, apiUrl: input.apiUrl });
  progress(`  Authorized! API key saved to ${path}`);
  printJson({
    status: 'authenticated',
    method: 'device_flow',
    credentialsPath: path,
  });
}

async function pollForApiKey(
  host: string,
  start: DeviceStartResponse
): Promise<string> {
  const deadline = Date.now() + start.expires_in * 1000;
  let intervalMs = Math.max(1, start.interval) * 1000;

  while (Date.now() < deadline) {
    await sleep(intervalMs);

    const result = await postJson<DeviceTokenResponse>(
      `${host}/auth/device/token`,
      { device_code: start.device_code },
      { allowErrorBody: true }
    );

    if ('status' in result && result.status === 'approved') {
      return result.api_key;
    }

    const error = 'error' in result ? result.error : 'unknown';
    switch (error) {
      case 'authorization_pending':
        break;
      case 'slow_down':
        // Back off as required by RFC 8628.
        intervalMs += 5000;
        break;
      case 'expired_token':
        throw new CliError(
          'The confirmation code expired before it was authorized. Run `loomta auth:login` again.',
          'cli_auth_expired'
        );
      case 'access_denied':
        throw new CliError(
          'Authorization was denied.',
          'cli_auth_denied'
        );
      default:
        throw new CliError(
          `Unexpected authorization response: ${error}`,
          'cli_auth_failed'
        );
    }
  }

  throw new CliError(
    'Timed out waiting for authorization. Run `loomta auth:login` again.',
    'cli_auth_timeout'
  );
}

async function postJson<T>(
  url: string,
  body: unknown,
  options?: { allowErrorBody?: boolean }
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new CliError(
      `Could not reach the Loomta API at ${new URL(url).host}. ${
        error instanceof Error ? error.message : String(error)
      }`,
      'network_error'
    );
  }

  const text = await response.text();
  const parsed = text ? safeJsonParse(text) : undefined;

  // The device-token endpoint signals pending/slow_down/etc. with a 400 body the
  // caller needs to inspect, so allow non-OK bodies through when asked.
  if (!response.ok && !options?.allowErrorBody) {
    const errorBody = (parsed ?? {}) as { code?: string; message?: string };
    throw new CliError(
      errorBody.message ?? `Request failed with status ${response.status}.`,
      errorBody.code ?? `http_${response.status}`
    );
  }

  return parsed as T;
}

function openBrowser(url: string): boolean {
  const platform = process.platform;
  const command =
    platform === 'darwin'
      ? 'open'
      : platform === 'win32'
        ? 'cmd'
        : 'xdg-open';
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Human-readable progress goes to stderr; stdout stays a single JSON document. */
function progress(message: string): void {
  process.stderr.write(`${message}\n`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
