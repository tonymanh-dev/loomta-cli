import type { Command } from 'commander';
import { LoomtaApiClient, pollJob, type SlideshowImageJob } from '../api.js';
import { CliError, failAndExit, printJson } from '../output.js';
import { parseJsonArray, splitIds } from '../util.js';

const POST_MODES = ['draft', 'now', 'schedule'] as const;
type PostMode = (typeof POST_MODES)[number];

const TEXT_STYLE_IDS = ['tiktok-sans', 'anton', 'montserrat', 'poppins', 'league-spartan'] as const;
const CAPTION_SIZES = ['small', 'medium', 'large'] as const;
const SLIDE_LENGTHS = ['short', 'medium', 'long'] as const;

export function registerSlidesCommands(program: Command): void {
  const slides = program
    .command('slides')
    .description('AI captions, slideshow rendering, and hands-off slideshow generation');

  slides
    .command('caption')
    .description('Generate a caption + per-slide captions for a TikTok photo slideshow (uses AI credits)')
    .requiredOption('-r, --request <text>', 'What the slideshow should be about (the topic, max 500 chars)')
    .option('-n, --slide-count <n>', 'Number of slides (3–10, default: 6)', (v) => Number.parseInt(v, 10))
    .option('-l, --language <lang>', 'Language for the generated text')
    .option(
      '--slide-length <length>',
      'short | medium | long — content density per slide (default: workspace default)'
    )
    .option('--image-prompt', 'Also generate an AI image prompt for each slide')
    .action(
      async (options: {
        request: string;
        slideCount?: number;
        language?: string;
        slideLength?: string;
        imagePrompt?: boolean;
      }) => {
        try {
          if (options.slideCount !== undefined && !Number.isInteger(options.slideCount)) {
            throw new CliError('--slide-count must be an integer between 3 and 10.', 'invalid_slide_count');
          }
          const client = await LoomtaApiClient.create();
          printJson(
            await client.postJson('/slides/caption', {
              topic: options.request,
              ...(options.slideCount !== undefined ? { slideCount: options.slideCount } : {}),
              ...(options.language ? { language: options.language } : {}),
              ...(options.slideLength ? { slideLength: options.slideLength } : {}),
              ...(options.imagePrompt ? { imagePrompt: true } : {}),
            })
          );
        } catch (error) {
          failAndExit(error);
        }
      }
    );

  slides
    .command('composite')
    .description('Bake captions onto uploaded images, producing composited slide media (free)')
    .requiredOption('--slides <json>', 'JSON array of { index, mediaId, caption } objects')
    .option('--text-style-id <id>', `Caption font style: ${TEXT_STYLE_IDS.join(' | ')}`)
    .option('--caption-size <size>', `${CAPTION_SIZES.join(' | ')} (default: workspace default)`)
    .action(async (options: { slides: string; textStyleId?: string; captionSize?: string }) => {
      try {
        const parsed = parseJsonArray(options.slides, '--slides', 'invalid_slides');
        assertEnum(options.textStyleId, TEXT_STYLE_IDS, '--text-style-id', 'invalid_text_style_id');
        assertEnum(options.captionSize, CAPTION_SIZES, '--caption-size', 'invalid_caption_size');
        const client = await LoomtaApiClient.create();
        printJson(
          await client.postJson('/slides/composite', {
            slides: parsed,
            ...(options.textStyleId ? { textStyleId: options.textStyleId } : {}),
            ...(options.captionSize ? { captionSize: options.captionSize } : {}),
          })
        );
      } catch (error) {
        failAndExit(error);
      }
    });

  const generate = slides
    .command('generate')
    .description('Hands-off slideshow: AI captions + AI images + post creation (async, uses AI image credits)')
    .requiredOption(
      '-i, --platform <ids>',
      'Comma-separated platform IDs (from `loomta platforms:list`)'
    )
    .requiredOption('--mode <mode>', 'draft | now | schedule')
    .option('-s, --scheduled-for <iso>', 'ISO 8601 publish time (required when --mode is schedule)')
    .option('-c, --content <text>', 'Overall post caption (falls back to the generated caption on the topic path)')
    // Topic path
    .option('--topic <text>', 'Topic to generate captions + image prompts from (max 500 chars)')
    .option('--slide-count <n>', 'Number of slides on the topic path (3–10, default: 6)', (v) => Number.parseInt(v, 10))
    .option('-l, --language <lang>', 'Language for generated text (topic path)')
    .option('--slide-length <length>', `${SLIDE_LENGTHS.join(' | ')} content density per slide (topic path)`)
    // Slides path
    .option('--slides <json>', 'JSON array of { index, caption, imagePrompt } (pre-written path)')
    // Shared styling
    .option('--text-style-id <id>', `Caption font style: ${TEXT_STYLE_IDS.join(' | ')}`)
    .option('--caption-size <size>', `${CAPTION_SIZES.join(' | ')}`)
    .option('--settings <json>', 'Provider settings as a JSON object string')
    .option('--wait', 'Poll until the generation job finishes and print the final job')
    .action(
      async (options: {
        platform: string;
        mode: string;
        scheduledFor?: string;
        content?: string;
        topic?: string;
        slideCount?: number;
        language?: string;
        slideLength?: string;
        slides?: string;
        textStyleId?: string;
        captionSize?: string;
        settings?: string;
        wait?: boolean;
      }) => {
        try {
          const platformIds = splitIds(options.platform);
          if (platformIds.length === 0) {
            throw new CliError('At least one platform ID is required.', 'platform_required');
          }

          const mode = assertMode(options.mode);
          if (mode === 'schedule' && !options.scheduledFor) {
            throw new CliError(
              'scheduledFor (-s) is required when --mode is schedule.',
              'scheduled_for_required'
            );
          }

          const hasTopic = options.topic !== undefined;
          const hasSlides = options.slides !== undefined;
          if (hasTopic === hasSlides) {
            throw new CliError(
              'Provide exactly one of --topic or --slides.',
              'invalid_request'
            );
          }
          if (options.slideCount !== undefined && !Number.isInteger(options.slideCount)) {
            throw new CliError('--slide-count must be an integer between 3 and 10.', 'invalid_slide_count');
          }
          assertEnum(options.textStyleId, TEXT_STYLE_IDS, '--text-style-id', 'invalid_text_style_id');
          assertEnum(options.captionSize, CAPTION_SIZES, '--caption-size', 'invalid_caption_size');

          const settings = options.settings
            ? parseSettingsObject(options.settings)
            : undefined;
          const slides = hasSlides
            ? parseJsonArray(options.slides as string, '--slides', 'invalid_slides')
            : undefined;

          const client = await LoomtaApiClient.create();
          const submitted = await client.postJson<{ jobId: string; status: string }>(
            '/slides/generate',
            {
              platformIds,
              mode,
              ...(options.content ? { content: options.content } : {}),
              ...(options.scheduledFor ? { scheduledFor: options.scheduledFor } : {}),
              ...(hasTopic ? { topic: options.topic } : {}),
              ...(options.slideCount !== undefined ? { slideCount: options.slideCount } : {}),
              ...(options.language ? { language: options.language } : {}),
              ...(options.slideLength ? { slideLength: options.slideLength } : {}),
              ...(slides ? { slides } : {}),
              ...(options.textStyleId ? { textStyleId: options.textStyleId } : {}),
              ...(options.captionSize ? { captionSize: options.captionSize } : {}),
              ...(settings ? { settings } : {}),
            }
          );

          if (!options.wait) {
            printJson(submitted);
            return;
          }

          const job: SlideshowImageJob = await pollJob(client, submitted.jobId);
          printJson(job);
          if (job.status === 'FAILED') {
            process.exitCode = 1;
          }
        } catch (error) {
          failAndExit(error);
        }
      }
    );

  generate
    .command('status <jobId>')
    .description('Check the status of a slideshow-generation job')
    .action(async (jobId: string) => {
      try {
        const client = await LoomtaApiClient.create();
        printJson(await client.get(`/slides/generate/${encodeURIComponent(jobId)}`));
      } catch (error) {
        failAndExit(error);
      }
    });
}

function assertMode(rawMode: string): PostMode {
  if (!POST_MODES.includes(rawMode as PostMode)) {
    throw new CliError(
      `Invalid --mode "${rawMode}". Use one of: ${POST_MODES.join(', ')}.`,
      'invalid_mode'
    );
  }
  return rawMode as PostMode;
}

function assertEnum(
  value: string | undefined,
  allowed: readonly string[],
  flag: string,
  code: string
): void {
  if (value !== undefined && !allowed.includes(value)) {
    throw new CliError(`Invalid ${flag} "${value}". Use one of: ${allowed.join(', ')}.`, code);
  }
}

function parseSettingsObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  throw new CliError('--settings must be a JSON object string.', 'invalid_settings');
}
