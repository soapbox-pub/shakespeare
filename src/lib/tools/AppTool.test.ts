import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NostrEvent, NostrFilter, NostrSigner } from '@nostrify/nostrify';

import { MockFS } from '@/test/MockFS';
import { AppTool } from './AppTool';

const PK = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);
const CWD = '/projects/my-app';

let relayEvents: NostrEvent[];
let published: NostrEvent[];

const pool = {
  query: vi.fn(async (filters: NostrFilter[]) => {
    const [f] = filters;
    return relayEvents.filter((e) => f.kinds?.includes(e.kind)
      && f.authors?.includes(e.pubkey)
      && (!f['#d'] || e.tags.some(([n, v]) => n === 'd' && f['#d']!.includes(v))));
  }),
  event: vi.fn(async (event: NostrEvent) => void published.push(event)),
  close: vi.fn(async () => {}),
};

function signerAs(pubkey: string): NostrSigner {
  return {
    getPublicKey: async () => pubkey,
    signEvent: vi.fn(async (t) => ({ ...t, id: 'f'.repeat(64), pubkey, sig: '0'.repeat(128) })),
  } as unknown as NostrSigner;
}

function appEvent(d: string, pubkey = PK): NostrEvent {
  return { id: 'e'.repeat(64), kind: 31990, pubkey, tags: [['d', d]], content: '{}', created_at: 1, sig: '' };
}

async function setup(signer: NostrSigner, stored?: string) {
  const fs = new MockFS();
  await fs.mkdir(CWD);
  if (stored) {
    await fs.writeFile(`${CWD}/.git/shakespeare/app.json`, JSON.stringify({ a: stored }));
  }
  const tool = new AppTool(fs, CWD, signer, PK, ['wss://relay.example']);
  vi.spyOn(tool as unknown as { createPool: () => unknown }, 'createPool').mockReturnValue(pool);
  await tool.execute({ action: 'view_app' });
  return { tool, fs };
}

function dOf(event: NostrEvent): string | undefined {
  return event.tags.find(([n]) => n === 'd')?.[1];
}

describe('AppTool update_app', () => {
  beforeEach(() => {
    relayEvents = [];
    published = [];
    vi.clearAllMocks();
  });

  it("publishes a new app under the project's id, whatever d the model passes", async () => {
    relayEvents = [appEvent('ditto')];
    const { tool } = await setup(signerAs(PK));
    await tool.execute({ action: 'update_app', name: 'Mine', d: 'ditto' } as never);
    expect(published).toHaveLength(1);
    expect(dOf(published[0])).toBe('my-app');
  });

  it("refuses to replace another of the user's apps named in the stored config", async () => {
    relayEvents = [appEvent('ditto')];
    const signer = signerAs(PK);
    const { tool } = await setup(signer, `31990:${PK}:ditto`);
    await expect(tool.execute({ action: 'update_app', name: 'Mine' })).rejects.toThrow('App dialog');
    expect(signer.signEvent).not.toHaveBeenCalled();
    expect(published).toHaveLength(0);
  });

  it('uses a stored d that names no app of the user yet', async () => {
    const { tool } = await setup(signerAs(PK), `31990:${PK}:custom-id`);
    await tool.execute({ action: 'update_app', name: 'Mine' });
    expect(dOf(published[0])).toBe('custom-id');
  });

  it("updates the project's own app", async () => {
    relayEvents = [appEvent('my-app')];
    const { tool } = await setup(signerAs(PK), `31990:${PK}:my-app`);
    await tool.execute({ action: 'update_app', name: 'Mine' });
    expect(dOf(published[0])).toBe('my-app');
  });

  it("ignores a stored coordinate of someone else's", async () => {
    const { tool } = await setup(signerAs(PK), `31990:${OTHER}:theirs`);
    await tool.execute({ action: 'update_app', name: 'Mine' });
    expect(dOf(published[0])).toBe('my-app');
  });

  it('refuses to publish what the signer signed as another account', async () => {
    const { tool } = await setup(signerAs(OTHER));
    await expect(tool.execute({ action: 'update_app', name: 'Mine' })).rejects.toThrow('different account');
    expect(published).toHaveLength(0);
  });
});
