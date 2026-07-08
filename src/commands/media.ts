import type { Command } from 'commander';
import { LoomtaApiClient } from '../api.js';
import { failAndExit, printJson } from '../output.js';

export function registerMediaCommands(program: Command): void {
  program
    .command('upload <file>')
    .description('Upload a local image or video and get a READY media object (with id)')
    .option('--mime-type <type>', 'Override the detected MIME type')
    .option('--media-type <type>', 'image or video (inferred from MIME type by default)')
    .option('--folder-id <id>', 'Place the upload in a media folder')
    .action(
      async (
        file: string,
        options: { mimeType?: string; mediaType?: string; folderId?: string }
      ) => {
        try {
          const client = await LoomtaApiClient.create();
          printJson(
            await client.uploadFile(file, {
              mimeType: options.mimeType,
              mediaType: options.mediaType,
              folderId: options.folderId,
            })
          );
        } catch (error) {
          failAndExit(error);
        }
      }
    );

  const media = program.command('media').description('Media library commands');

  media
    .command('list')
    .description('List uploaded media objects')
    .option('--folder-id <id>', 'Filter by folder id, or "null" for the root folder')
    .option('--media-type <type>', 'Filter by image or video')
    .option('--source <source>', 'upload | composite | generated | all (default: upload)')
    .action(async (options: { folderId?: string; mediaType?: string; source?: string }) => {
      try {
        const client = await LoomtaApiClient.create();
        printJson(
          await client.get('/media', {
            folderId: options.folderId,
            mediaType: options.mediaType,
            source: options.source,
          })
        );
      } catch (error) {
        failAndExit(error);
      }
    });

  const folders = media
    .command('folders')
    .description('Media folder commands');

  folders
    .command('list')
    .description('List media folders')
    .action(async () => {
      try {
        const client = await LoomtaApiClient.create();
        printJson(await client.get('/media/folders'));
      } catch (error) {
        failAndExit(error);
      }
    });

  folders
    .command('create <name>')
    .description('Create a media folder')
    .action(async (name: string) => {
      try {
        const client = await LoomtaApiClient.create();
        printJson(await client.postJson('/media/folders', { name }));
      } catch (error) {
        failAndExit(error);
      }
    });
}
