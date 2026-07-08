import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { resolveBaseUrl, resolveCredentials } from './config.js';
import { CliError } from './output.js';

interface ApiErrorBody {
  code?: string;
  message?: string;
  details?: unknown;
}

export class LoomtaApiClient {
  private constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  /**
   * Builds a client from an explicit key (used by `auth:login` before anything
   * is persisted) or from resolved credentials (env → stored file).
   */
  static async create(options?: {
    apiKey?: string;
    apiUrl?: string;
  }): Promise<LoomtaApiClient> {
    if (options?.apiKey) {
      return new LoomtaApiClient(resolveBaseUrl(options.apiUrl), options.apiKey);
    }

    const credentials = await resolveCredentials();
    if (!credentials) {
      throw new CliError(
        'No API key found. Run `loomta auth:login` (or `--api-key <key>`) or set LOOMTA_API_KEY.',
        'not_authenticated'
      );
    }

    return new LoomtaApiClient(
      resolveBaseUrl(options?.apiUrl ?? credentials.apiUrl),
      credentials.apiKey
    );
  }

  async get<T>(path: string, query?: Record<string, string | undefined>): Promise<T> {
    return this.request<T>('GET', path, { query });
  }

  async postJson<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, { jsonBody: body });
  }

  async patchJson<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('PATCH', path, { jsonBody: body });
  }

  async delete(path: string): Promise<void> {
    await this.request<void>('DELETE', path, {});
  }

  /** Uploads a local file via multipart/form-data to `POST /media`. */
  async uploadFile<T>(
    filePath: string,
    options?: { mimeType?: string; mediaType?: string; folderId?: string | null }
  ): Promise<T> {
    let bytes: Buffer;
    try {
      bytes = await readFile(filePath);
    } catch {
      throw new CliError(`File not found or unreadable: ${filePath}`, 'file_unreadable');
    }

    const form = new FormData();
    const fileName = basename(filePath);
    const mimeType = options?.mimeType ?? inferMimeType(fileName);
    form.set('file', new Blob([bytes], { type: mimeType }), fileName);
    form.set('fileName', fileName);
    form.set('mimeType', mimeType);
    if (options?.mediaType) {
      form.set('mediaType', options.mediaType);
    }
    if (options?.folderId !== undefined) {
      form.set('folderId', options.folderId === null ? 'null' : options.folderId);
    }

    return this.request<T>('POST', '/media', { formBody: form });
  }

  private async request<T>(
    method: string,
    path: string,
    options: {
      query?: Record<string, string | undefined>;
      jsonBody?: unknown;
      formBody?: FormData;
    }
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined) {
          url.searchParams.set(key, value);
        }
      }
    }

    const headers: Record<string, string> = {
      authorization: `Bearer ${this.apiKey}`,
    };
    let body: string | FormData | undefined;
    if (options.jsonBody !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.jsonBody);
    } else if (options.formBody) {
      body = options.formBody;
    }

    let response: Response;
    try {
      response = await fetch(url, { method, headers, body });
    } catch (error) {
      throw new CliError(
        `Could not reach the Loomta API at ${url.host}. ${
          error instanceof Error ? error.message : String(error)
        }`,
        'network_error'
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    const parsed = text ? safeJsonParse(text) : undefined;

    if (!response.ok) {
      const errorBody = (parsed ?? {}) as ApiErrorBody;
      throw new CliError(
        errorBody.message ?? `Request failed with status ${response.status}.`,
        errorBody.code ?? `http_${response.status}`,
        errorBody.details
      );
    }

    return parsed as T;
  }
}

/** Terminal + in-flight states reported by a slideshow-generation job. */
export interface SlideshowImageJob {
  id: string;
  status: 'WAITING' | 'PROCESSING' | 'DONE' | 'FAILED' | string;
  total: number;
  completed: number;
  postGroupId: string | null;
  error: string | null;
}

const TERMINAL_JOB_STATES = new Set(['DONE', 'FAILED']);

/**
 * Polls `GET /slides/generate/{jobId}` on an interval until the job reaches a
 * terminal state (`DONE`/`FAILED`) or the overall timeout elapses. Dependency-free.
 */
export async function pollJob(
  client: LoomtaApiClient,
  jobId: string,
  options?: { intervalMs?: number; timeoutMs?: number }
): Promise<SlideshowImageJob> {
  const intervalMs = options?.intervalMs ?? 2000;
  const timeoutMs = options?.timeoutMs ?? 5 * 60 * 1000;
  const deadline = Date.now() + timeoutMs;
  const path = `/slides/generate/${encodeURIComponent(jobId)}`;

  for (;;) {
    const job = await client.get<SlideshowImageJob>(path);
    if (TERMINAL_JOB_STATES.has(job.status)) {
      return job;
    }
    if (Date.now() + intervalMs > deadline) {
      throw new CliError(
        `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for job ${jobId} (last status: ${job.status}). It may still be running — check \`loomta slides:generate:status ${jobId}\`.`,
        'poll_timeout'
      );
    }
    await sleep(intervalMs);
  }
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

function inferMimeType(fileName: string): string {
  const ext = fileName.toLowerCase().split('.').pop();
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    default:
      return 'application/octet-stream';
  }
}
