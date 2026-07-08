import type { Command } from 'commander';
import { LoomtaApiClient } from '../api.js';
import { CliError, failAndExit, printJson } from '../output.js';
import { parseJsonArray, splitIds } from '../util.js';

const POST_MODES = ['draft', 'now', 'schedule'] as const;
type PostMode = (typeof POST_MODES)[number];

const PUBLISH_MODES = ['now', 'schedule'] as const;

export function registerPostCommands(program: Command): void {
  const posts = program.command('posts').description('Create and manage posts');

  posts
    .command('create')
    .description('Create a post for one or more platforms')
    .requiredOption('-c, --content <text>', 'Post caption / content')
    .requiredOption(
      '-i, --platform <ids>',
      'Comma-separated platform IDs (from `loomta platforms:list`)'
    )
    .option(
      '-m, --media <ids>',
      'Comma-separated media IDs (from `loomta upload`). Required for TikTok.'
    )
    .option('--mode <mode>', 'draft | now | schedule (default: now, or schedule if -s is set)')
    .option('-s, --scheduled-for <iso>', 'ISO 8601 time to publish, e.g. 2026-07-01T12:00:00Z')
    .option('--settings <json>', 'Provider settings as a JSON string')
    .option('--comments <json>', 'JSON array of comment objects { content, delayInMinutes?, mediaIds?, settings? }')
    .action(
      async (options: {
        content: string;
        platform: string;
        media?: string;
        mode?: string;
        scheduledFor?: string;
        settings?: string;
        comments?: string;
      }) => {
        try {
          const platformIds = splitIds(options.platform);
          if (platformIds.length === 0) {
            throw new CliError('At least one platform ID is required.', 'platform_required');
          }

          const mode = resolveMode(options.mode, options.scheduledFor);
          if (mode === 'schedule' && !options.scheduledFor) {
            throw new CliError(
              'scheduledFor (-s) is required when --mode is schedule.',
              'scheduled_for_required'
            );
          }

          const settings = parseSettings(options.settings);
          const comments = options.comments
            ? parseJsonArray(options.comments, '--comments', 'invalid_comments')
            : undefined;
          const mediaIds = splitIds(options.media);

          const client = await LoomtaApiClient.create();
          printJson(
            await client.postJson('/posts', {
              platformIds,
              content: options.content,
              mode,
              ...(options.scheduledFor ? { scheduledFor: options.scheduledFor } : {}),
              ...(mediaIds.length > 0 ? { mediaIds } : {}),
              ...(settings ? { settings } : {}),
              ...(comments ? { comments } : {}),
            })
          );
        } catch (error) {
          failAndExit(error);
        }
      }
    );

  posts
    .command('list')
    .description('List posts in a date range (defaults to the API’s default window)')
    .option('--start-date <iso>', 'ISO 8601 start of range')
    .option('--end-date <iso>', 'ISO 8601 end of range')
    .action(async (options: { startDate?: string; endDate?: string }) => {
      try {
        const client = await LoomtaApiClient.create();
        printJson(
          await client.get('/posts', {
            startDate: options.startDate,
            endDate: options.endDate,
          })
        );
      } catch (error) {
        failAndExit(error);
      }
    });

  posts
    .command('get <postId>')
    .description('Get a single post group (root + comments)')
    .action(async (postId: string) => {
      try {
        const client = await LoomtaApiClient.create();
        printJson(await client.get(`/posts/${encodeURIComponent(postId)}`));
      } catch (error) {
        failAndExit(error);
      }
    });

  posts
    .command('reschedule <postId>')
    .description('Change the scheduled time of a post')
    .requiredOption('-s, --scheduled-for <iso>', 'New ISO 8601 publish time')
    .action(async (postId: string, options: { scheduledFor: string }) => {
      try {
        const client = await LoomtaApiClient.create();
        printJson(
          await client.patchJson(`/posts/${encodeURIComponent(postId)}/schedule`, {
            scheduledFor: options.scheduledFor,
          })
        );
      } catch (error) {
        failAndExit(error);
      }
    });

  posts
    .command('publish <postId>')
    .description('Publish or schedule a DRAFT post')
    .option('--mode <mode>', 'now | schedule (default: now)')
    .option('-s, --scheduled-for <iso>', 'ISO 8601 publish time (required when --mode is schedule)')
    .action(async (postId: string, options: { mode?: string; scheduledFor?: string }) => {
      try {
        const mode = options.mode ?? 'now';
        if (!PUBLISH_MODES.includes(mode as (typeof PUBLISH_MODES)[number])) {
          throw new CliError(
            `Invalid --mode "${mode}". Use one of: ${PUBLISH_MODES.join(', ')}.`,
            'invalid_mode'
          );
        }
        if (mode === 'schedule' && !options.scheduledFor) {
          throw new CliError(
            'scheduledFor (-s) is required when --mode is schedule.',
            'scheduled_for_required'
          );
        }
        const client = await LoomtaApiClient.create();
        printJson(
          await client.postJson(`/posts/${encodeURIComponent(postId)}/publish`, {
            mode,
            ...(options.scheduledFor ? { scheduledFor: options.scheduledFor } : {}),
          })
        );
      } catch (error) {
        failAndExit(error);
      }
    });

  posts
    .command('delete <postId>')
    .description('Delete a post (and its group)')
    .action(async (postId: string) => {
      try {
        const client = await LoomtaApiClient.create();
        await client.delete(`/posts/${encodeURIComponent(postId)}`);
        printJson({ status: 'deleted', postId });
      } catch (error) {
        failAndExit(error);
      }
    });
}

function resolveMode(rawMode: string | undefined, scheduledFor: string | undefined): PostMode {
  if (rawMode) {
    if (!POST_MODES.includes(rawMode as PostMode)) {
      throw new CliError(
        `Invalid --mode "${rawMode}". Use one of: ${POST_MODES.join(', ')}.`,
        'invalid_mode'
      );
    }
    return rawMode as PostMode;
  }
  return scheduledFor ? 'schedule' : 'now';
}

function parseSettings(raw: string | undefined): Record<string, unknown> | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    throw new Error('not an object');
  } catch {
    throw new CliError('--settings must be a JSON object string.', 'invalid_settings');
  }
}
