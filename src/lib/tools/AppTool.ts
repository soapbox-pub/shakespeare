import { z } from 'zod';
import { NPool, NRelay1 } from '@nostrify/nostrify';
import type { NostrEvent, NostrSigner } from '@nostrify/nostrify';

import { DotAI } from '../DotAI';
import { buildAppEvent } from '../appEvent';
import { assertSignedBy } from '../signedBy';
import type { Tool, ToolResult } from './Tool';
import type { JSRuntimeFS } from '../JSRuntime';

interface AppToolParams {
  action: 'view_app' | 'update_app';
  name?: string;
  about?: string;
  picture?: string;
  website?: string;
  supported_kinds?: string[];
  web_handlers?: Array<{ url: string; type?: string }>;
}

/**
 * AI tool for viewing and updating the project's NIP-89 kind 31990 app event.
 *
 * The agent must call `view_app` at least once in a session before calling `update_app`.
 * This ensures the agent is aware of the current state before making changes.
 *
 * The `d` tag isn't the agent's to choose: a kind 31990 is replaced by any
 * newer one at the same coordinate, so a `d` taken from the conversation (or
 * from a project's contents) could overwrite another of the user's apps. A
 * new app's `d` is the project's id. One stored in `.git/shakespeare/app.json`
 * (which the agent can also write) is used only if it is the user's and is
 * the project's id, or names no app of theirs on the relays yet; any other
 * app the user has published is changed only from the App dialog.
 */
export class AppTool implements Tool<AppToolParams> {
  private hasViewed = false;

  readonly description =
    'View or update the project\'s Nostr app (NIP-89 kind 31990). ' +
    'Use "view_app" to see the current app event. ' +
    'Use "update_app" to create or update the app event (you MUST call view_app first in this session before updating). ' +
    'This publishes the event using the user\'s own Nostr signer.';

  readonly inputSchema = z.object({
    action: z.enum(['view_app', 'update_app']).describe('The action to perform.'),
    name: z.string().optional().describe('App name (required for update_app if creating new).'),
    about: z.string().optional().describe('Short description of the app.'),
    picture: z.string().optional().describe('URL to the app icon.'),
    website: z.string().optional().describe('App website URL.'),
    supported_kinds: z.array(z.string()).optional().describe('Array of event kind numbers this app handles.'),
    web_handlers: z.array(z.object({
      url: z.string().describe('Handler URL pattern with <bech32> placeholder.'),
      type: z.string().optional().describe('NIP-19 type handled by this URL (e.g. "nevent", "nprofile").'),
    })).optional().describe('Web handler URL patterns.'),
  });

  constructor(
    private fs: JSRuntimeFS,
    private cwd: string,
    private signer: NostrSigner | undefined,
    private pubkey: string | undefined,
    private relayUrls: string[],
  ) {}

  async execute(args: AppToolParams): Promise<ToolResult> {
    switch (args.action) {
      case 'view_app':
        return this.viewApp();
      case 'update_app':
        return this.updateApp(args);
      default:
        throw new Error(`Unknown action: ${args.action}`);
    }
  }

  private async viewApp(): Promise<ToolResult> {
    const dotAI = new DotAI(this.fs, this.cwd);
    const config = await dotAI.readAppConfig();

    if (!config) {
      this.hasViewed = true;
      return {
        content: JSON.stringify({
          status: 'no_app',
          message: 'No app has been published for this project yet. Use update_app to create one.',
        }, null, 2),
      };
    }

    // Parse the "a" coordinate
    const parts = config.a.split(':');
    if (parts.length < 3) {
      this.hasViewed = true;
      return {
        content: JSON.stringify({
          status: 'error',
          message: `Invalid app coordinate stored: ${config.a}`,
        }, null, 2),
      };
    }

    const kind = parseInt(parts[0], 10);
    const pubkey = parts[1];
    const dTag = parts.slice(2).join(':');

    // Query relays for the event
    const pool = this.createPool();

    try {
      const events = await pool.query(
        [{
          kinds: [kind],
          authors: [pubkey],
          '#d': [dTag],
          limit: 1,
        }],
        { signal: AbortSignal.timeout(5000) },
      );

      this.hasViewed = true;

      if (events.length === 0) {
        return {
          content: JSON.stringify({
            status: 'not_found',
            a: config.a,
            message: 'App coordinate is stored locally but the event was not found on relays. It may have been deleted or the relays are unavailable. Use update_app to republish.',
          }, null, 2),
        };
      }

      const event = events.reduce((latest, current) =>
        current.created_at > latest.created_at ? current : latest,
      );

      // Parse content metadata
      let metadata: Record<string, string> = {};
      try {
        if (event.content) {
          metadata = JSON.parse(event.content);
        }
      } catch {
        // Invalid JSON content
      }

      const supportedKinds = event.tags
        .filter(([t]) => t === 'k')
        .map(([, v]) => v);

      const webHandlers = event.tags
        .filter(([t]) => t === 'web')
        .map(([, url, type]) => ({ url, type }));

      return {
        content: JSON.stringify({
          status: 'found',
          a: config.a,
          id: event.id,
          pubkey: event.pubkey,
          created_at: event.created_at,
          metadata: {
            name: metadata.name ?? null,
            about: metadata.about ?? null,
            picture: metadata.picture ?? null,
            website: metadata.website ?? null,
          },
          d_tag: dTag,
          supported_kinds: supportedKinds,
          web_handlers: webHandlers,
          all_tags: event.tags,
        }, null, 2),
      };
    } finally {
      await pool.close();
    }
  }

  private async updateApp(args: AppToolParams): Promise<ToolResult> {
    if (!this.hasViewed) {
      throw new Error(
        'You must call view_app first before updating the app. ' +
        'This ensures you are aware of the current state of the app before making changes.',
      );
    }

    if (!this.signer) {
      throw new Error('User must be logged in with Nostr to publish an app event.');
    }

    if (!this.pubkey) {
      throw new Error('User pubkey is not available.');
    }

    // Check if an existing app is stored
    const dotAI = new DotAI(this.fs, this.cwd);
    const existingConfig = await dotAI.readAppConfig();

    if (!args.name?.trim()) {
      throw new Error('App name is required. Provide a "name" parameter.');
    }

    const projectId = this.cwd.split('/').filter(Boolean).pop();
    if (!projectId) {
      throw new Error('Could not tell which project this is.');
    }

    // The d-tag: the stored one if it is this user's, else the project's id.
    let dTag = projectId;
    const stored = existingConfig?.a.split(':');
    if (stored && stored.length >= 3 && stored[0] === '31990' && stored[1] === this.pubkey) {
      dTag = stored.slice(2).join(':');
    }

    if (dTag !== projectId) {
      const existing = await this.findUserApp(dTag);
      if (existing !== null) {
        throw new Error(
          `The app stored for this project ("${dTag}") isn't named after the project, and the user already has an app ` +
          'published under that identifier, so it could be another app. Ask the user to update it from the App dialog ' +
          '(project menu, App) instead.',
        );
      }
    }

    // Build event content and tags
    const { content, tags } = await buildAppEvent(
      {
        name: args.name,
        about: args.about,
        picture: args.picture,
        website: args.website,
        dTag,
        supportedKinds: args.supported_kinds,
        webHandlers: args.web_handlers,
      },
      { fs: this.fs, cwd: this.cwd, pubkey: this.pubkey },
    );

    // Add client tag
    if (typeof location !== 'undefined' && location.protocol === 'https:') {
      tags.push(['client', location.hostname]);
    }

    // Sign the event
    const event = await this.signer.signEvent({
      kind: 31990,
      content,
      tags,
      created_at: Math.floor(Date.now() / 1000),
    });
    assertSignedBy(event, this.pubkey);

    // Publish to relays
    const pool = this.createPool();

    try {
      await pool.event(event, { signal: AbortSignal.timeout(10_000) });

      // Store the "a" coordinate
      const aValue = `31990:${event.pubkey}:${dTag}`;
      await dotAI.writeAppConfig({ a: aValue });

      return {
        content: JSON.stringify({
          status: 'published',
          a: aValue,
          id: event.id,
          pubkey: event.pubkey,
          name: args.name!.trim(),
          message: existingConfig
            ? `App "${args.name!.trim()}" has been updated on Nostr.`
            : `App "${args.name!.trim()}" has been published to Nostr.`,
        }, null, 2),
      };
    } finally {
      await pool.close();
    }
  }

  /**
   * The user's kind 31990 with this `d` tag on the relays, null if there is
   * none. Throws if the relays can't be asked, since a missing answer can't
   * show that nothing would be replaced.
   */
  private async findUserApp(dTag: string): Promise<NostrEvent | null> {
    const pool = this.createPool();
    try {
      const events = await pool.query(
        [{ kinds: [31990], authors: [this.pubkey!], '#d': [dTag], limit: 1 }],
        { signal: AbortSignal.timeout(5000) },
      );
      return events.find((e) => e.pubkey === this.pubkey) ?? null;
    } catch {
      throw new Error(`Could not check the relays for an app named "${dTag}" already. Try again later.`);
    } finally {
      await pool.close();
    }
  }

  private createPool(): NPool {
    const relayUrls = this.relayUrls;
    return new NPool({
      open(url) {
        return new NRelay1(url);
      },
      eventRouter() {
        return [...relayUrls];
      },
      reqRouter(filters) {
        return new Map(
          relayUrls.map((url) => [url, filters]),
        );
      },
    });
  }
}
