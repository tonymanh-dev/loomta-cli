import type { Command } from 'commander';
import { LoomtaApiClient } from '../api.js';
import { failAndExit, printJson } from '../output.js';

export function registerPlatformCommands(program: Command): void {
  const platforms = program
    .command('platforms')
    .description('Discover connected social accounts (TikTok, etc.)');

  platforms
    .command('list')
    .description('List the workspace’s connected platforms and their IDs')
    .action(async () => {
      try {
        const client = await LoomtaApiClient.create();
        printJson(await client.get('/platforms'));
      } catch (error) {
        failAndExit(error);
      }
    });

  platforms
    .command('schema <platformId>')
    .description('Get the posting schema (limits, settings fields) for a platform')
    .action(async (platformId: string) => {
      try {
        const client = await LoomtaApiClient.create();
        printJson(await client.get(`/platforms/${encodeURIComponent(platformId)}/schema`));
      } catch (error) {
        failAndExit(error);
      }
    });
}
