import { describe, expect, it } from 'vitest';
import type { NostrEvent } from '@nostrify/nostrify';

import {
  deletesSensitiveRecord,
  deletionLookupFilter,
  describeSignTarget,
  looksLikeMnemonic,
  NEVER_REMEMBER_SIGN_KINDS,
  sensitivePlaintextType,
} from './previewSignerGuards';

const PK = 'a'.repeat(64);
const MNEMONIC_12 = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const MONERO_25 = Array.from({ length: 25 }, () => 'gourmet').join(' ');

function tpl(kind: number, tags: string[][] = [], content = '') {
  return { kind, tags, content, created_at: 0 };
}

describe('NEVER_REMEMBER_SIGN_KINDS', () => {
  it('covers HTTP, relay and Blossom auth, deletions, NIP-46, NWC and the Cashu wallet', () => {
    for (const kind of [27235, 22242, 24242, 5, 23194, 17375, 7375, 7376, 24133]) {
      expect(NEVER_REMEMBER_SIGN_KINDS.has(kind)).toBe(true);
    }
    expect(NEVER_REMEMBER_SIGN_KINDS.has(1)).toBe(false);
  });
});

describe('sensitivePlaintextType', () => {
  it('finds seed phrases, bare or nested in JSON', () => {
    expect(looksLikeMnemonic(MNEMONIC_12)).toBe(true);
    expect(sensitivePlaintextType(MNEMONIC_12)).toBe('wallet');
    expect(sensitivePlaintextType(MONERO_25)).toBe('wallet');
    expect(sensitivePlaintextType(JSON.stringify({ backup: { words: MNEMONIC_12 } }))).toBe('secret');
    expect(sensitivePlaintextType(JSON.stringify([['note', MONERO_25]]))).toBe('secret');
  });

  it('finds wallet backups, NIP-60 keys and proofs, NWC URIs and nsecs', () => {
    expect(sensitivePlaintextType('{"seed":"x","restoreHeight":1}')).toBe('wallet');
    expect(sensitivePlaintextType('[["privkey","00"],["mint","https://m"]]')).toBe('ecash');
    expect(sensitivePlaintextType('{"mint":"https://m","proofs":[]}')).toBe('ecash');
    expect(sensitivePlaintextType('{"c":"nostr+walletconnect://abc?secret=1"}')).toBe('secret');
    expect(sensitivePlaintextType(`my key nsec1${'q'.repeat(58)}`)).toBe('secret');
  });

  it('leaves ordinary messages alone', () => {
    expect(sensitivePlaintextType('hello there, how are you?')).toBeNull();
    expect(sensitivePlaintextType('{"theme":"dark","tags":[["p","x"]]}')).toBeNull();
    expect(sensitivePlaintextType('abandon ship')).toBeNull();
  });
});

describe('describeSignTarget', () => {
  it('shows what an HTTP auth, Blossom auth or relay AUTH unlocks', () => {
    expect(describeSignTarget(tpl(27235, [['u', 'https://ai.example/v1'], ['method', 'post']]))).toEqual({
      type: 'httpAuth', url: 'https://ai.example/v1', method: 'POST',
    });
    expect(describeSignTarget(tpl(24242, [['t', 'delete'], ['x', 'h1'], ['server', 'https://b']]))).toEqual({
      type: 'blossomAuth', action: 'delete', servers: ['https://b'], hashes: ['h1'],
    });
    expect(describeSignTarget(tpl(22242, [['relay', 'wss://r']]))).toEqual({ type: 'relayAuth', relay: 'wss://r' });
    expect(describeSignTarget(tpl(1))).toBeUndefined();
  });
});

describe('deletesSensitiveRecord', () => {
  it('flags a deletion of a Monero wallet backup by coordinate', () => {
    expect(deletesSensitiveRecord(tpl(5, [['a', `30078:${PK}:ditto.pub/monero-wallet`]]))).toBe(true);
    expect(deletesSensitiveRecord(tpl(5, [['a', `30078:${PK}:other-app/settings`]]))).toBe(false);
  });

  it('flags a deletion of the Cashu wallet by coordinate or kind', () => {
    expect(deletesSensitiveRecord(tpl(5, [['a', `17375:${PK}:`]]))).toBe(true);
    expect(deletesSensitiveRecord(tpl(5, [['e', 'x'.repeat(64)], ['k', '7375']]))).toBe(true);
  });

  it('flags a deletion by id of an event found to be a wallet record', () => {
    const id = 'b'.repeat(64);
    const template = tpl(5, [['e', id]]);
    expect(deletionLookupFilter(template, PK)).toEqual({ ids: [id], authors: [PK], limit: 1 });
    const wallet = { id, kind: 30078, pubkey: PK, tags: [['d', 'x/monero-wallet']], content: '', created_at: 0, sig: '' } as NostrEvent;
    expect(deletesSensitiveRecord(template, [wallet])).toBe(true);
    expect(deletesSensitiveRecord(template, [{ ...wallet, kind: 1, tags: [] }])).toBe(false);
  });
});
