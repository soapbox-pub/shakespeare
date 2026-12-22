import { describe, expect, it, vi } from 'vitest';
import type { NostrEvent, NostrSigner } from '@nostrify/nostrify';

import { MockFS } from '@/test/MockFS';
import { NsiteAdapter } from '@/lib/deploy/NsiteAdapter';
import { assertSignedBy } from './signedBy';

const PK = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

function event(pubkey: string): NostrEvent {
  return { id: 'f'.repeat(64), kind: 1, pubkey, tags: [], content: '', created_at: 0, sig: '' };
}

describe('assertSignedBy', () => {
  it('accepts an event by the logged-in pubkey and refuses another', () => {
    expect(() => assertSignedBy(event(PK), PK)).not.toThrow();
    expect(() => assertSignedBy(event(OTHER), PK)).toThrow('different account');
  });
});

describe('NsiteAdapter', () => {
  it('refuses to deploy when the signer is on another account than the login', async () => {
    const fs = new MockFS();
    await fs.writeFile('/projects/p/dist/index.html', '<html></html>');
    const signer = {
      getPublicKey: async () => OTHER,
      signEvent: vi.fn(),
    } as unknown as NostrSigner;
    const adapter = new NsiteAdapter({
      fs,
      nostr: {} as never,
      signer,
      pubkey: PK,
      gateway: 'nsite.example',
      relayUrls: [],
      blossomServers: ['https://blossom.example'],
    });
    await expect(adapter.deploy({ projectId: 'p', projectPath: '/projects/p' })).rejects.toThrow('different account');
    expect(signer.signEvent).not.toHaveBeenCalled();
  });
});
