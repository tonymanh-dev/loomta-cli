/**
 * Every command prints a single JSON document to stdout so the CLI is trivial
 * to parse from a shell script or an AI agent. Diagnostics go to stderr.
 */
export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export class CliError extends Error {
  constructor(
    message: string,
    readonly code: string = 'cli_error',
    readonly details?: unknown
  ) {
    super(message);
    this.name = 'CliError';
  }
}

/**
 * Prints a structured error to stderr and exits non-zero. Keeping the shape
 * stable (`{ error: { code, message, details } }`) lets agents branch on
 * failures without scraping prose.
 */
export function failAndExit(error: unknown): never {
  if (error instanceof CliError) {
    process.stderr.write(
      `${JSON.stringify(
        { error: { code: error.code, message: error.message, details: error.details } },
        null,
        2
      )}\n`
    );
  } else if (error instanceof Error) {
    process.stderr.write(
      `${JSON.stringify(
        { error: { code: 'unexpected_error', message: error.message } },
        null,
        2
      )}\n`
    );
  } else {
    process.stderr.write(
      `${JSON.stringify(
        { error: { code: 'unexpected_error', message: String(error) } },
        null,
        2
      )}\n`
    );
  }
  process.exit(1);
}
