import { CliError } from './output.js';

/** Splits a comma-separated flag value (e.g. `-i a,b,c`) into a trimmed id list. */
export function splitIds(value: string | undefined): string[] {
  if (!value) {
    return [];
  }
  return value
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

/** Parses a `--flag '{...}'` JSON object string, failing with a friendly error. */
export function parseJsonObject(
  raw: string | undefined,
  flag: string,
  code: string
): Record<string, unknown> | undefined {
  if (!raw) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CliError(`${flag} must be a valid JSON object string.`, code);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CliError(`${flag} must be a JSON object.`, code);
  }
  return parsed as Record<string, unknown>;
}

/** Parses a `--flag '[...]'` non-empty JSON array string, failing with a friendly error. */
export function parseJsonArray(raw: string, flag: string, code: string): unknown[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CliError(`${flag} must be a valid JSON array.`, code);
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new CliError(`${flag} must be a non-empty JSON array.`, code);
  }
  return parsed;
}
