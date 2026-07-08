import { createRequire } from 'node:module';
import { Command } from 'commander';
import { registerAuthCommands } from './commands/auth.js';
import { registerPlatformCommands } from './commands/platforms.js';
import { registerMediaCommands } from './commands/media.js';
import { registerPostCommands } from './commands/posts.js';
import { registerSlidesCommands } from './commands/slides.js';
import { failAndExit } from './output.js';

const { version } = createRequire(import.meta.url)('../package.json') as { version: string };

const program = new Command();

program
  .name('loomta')
  .description('Loomta CLI — schedule and publish TikTok posts from the terminal or an AI agent.')
  .version(version)
  // Accept both `posts:create` (colon syntax, familiar to agents) and
  // `posts create` (commander subcommands). normalizeColonArgs rewrites the
  // former into the latter before commander parses.
  .enablePositionalOptions();

registerAuthCommands(program);
registerPlatformCommands(program);
registerMediaCommands(program);
registerPostCommands(program);
registerSlidesCommands(program);

async function main(): Promise<void> {
  await program.parseAsync(normalizeColonArgs(process.argv));
}

/**
 * Rewrites a leading colon-delimited token into space-separated subcommands so
 * colon-style commands resolve to commander subcommands — e.g. `posts:create` →
 * `posts create` and `slides:generate:status` → `slides generate status`.
 */
function normalizeColonArgs(argv: string[]): string[] {
  const [node, script, first, ...rest] = argv;
  if (first && /^[a-z]+(:[a-z-]+)+$/.test(first)) {
    return [node!, script!, ...first.split(':'), ...rest];
  }
  return argv;
}

main().catch(failAndExit);
