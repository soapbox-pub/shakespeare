/**
 * Checks on what the preview asks the user's signer to do, beyond the
 * per-kind grants in `previewPermissions.ts`: kinds whose signatures act
 * with the user's identity elsewhere (never remembered), decrypted plaintext
 * that holds a secret (asked about every time), and deletions aimed at a
 * wallet (flagged as destructive).
 *
 * Ported from Ditto's nsite signer (`nsiteSignTargets.ts`,
 * `nsiteSignerGuards.ts`, `nsiteDestructive.ts`).
 */
import type { NostrEvent, NostrFilter } from '@nostrify/nostrify';
import { wordlist as BIP39_ENGLISH } from '@scure/bip39/wordlists/english.js';

/**
 * NIP-60 Cashu wallet kinds, encrypted to the user's own key: the wallet
 * (17375, its private key and mints), unspent tokens (7375, ecash proofs,
 * which are money to whoever reads them) and spending history (7376).
 */
export const NIP60_WALLET_KINDS: ReadonlySet<number> = new Set([17375, 7375, 7376]);

/**
 * Kinds the preview may never get a remembered grant to sign: each one acts
 * with the user's identity somewhere else, or holds their money, so one grant
 * would let the project do it silently, again and again.
 *
 * - 5: deletion of the user's events
 * - 22242: relay AUTH (NIP-42), logging in to a relay as the user
 * - 24242: Blossom authorization, uploading or deleting the user's files
 * - 27235: HTTP auth (NIP-98), logging in to a web service as the user (the
 *   AI provider takes these from the same signer)
 * - 24133: NIP-46 remote signing messages
 * - 23194: Nostr Wallet Connect requests (NIP-47), paying from a wallet
 * - 17375, 7375, 7376: the NIP-60 Cashu wallet, its tokens and history
 */
export const NEVER_REMEMBER_SIGN_KINDS: ReadonlySet<number> = new Set([
  5, 22242, 24242, 27235, 24133, 23194, ...NIP60_WALLET_KINDS,
]);

/** The `d` tag suffix of a Monero wallet backup (kind 30078), as Ditto writes it. */
export const MONERO_RECORD_D_SUFFIX = 'monero-wallet';

/** Whether a kind and `d` tag name a record that holds a wallet. */
export function isSensitiveRecord(kind: number, dTag: string | null): boolean {
  if (NIP60_WALLET_KINDS.has(kind)) return true;
  if (kind === 30078 && dTag !== null) {
    return dTag === MONERO_RECORD_D_SUFFIX || dTag.endsWith(`/${MONERO_RECORD_D_SUFFIX}`);
  }
  return false;
}

// ---------------------------------------------------------------------------
// Sensitive plaintext
// ---------------------------------------------------------------------------

/** Keys only a Monero wallet backup holds. */
const WALLET_KEYS = ['seed', 'cachePassword'];

/** Whether `text` has `"key":` for `key`, as JSON writes it. */
function hasJsonKey(text: string, key: string): boolean {
  return new RegExp(`"${key}"\\s*:`).test(text);
}

const BIP39_WORDS = new Set(BIP39_ENGLISH);

/** Word counts of BIP-39 mnemonics. */
const BIP39_LENGTHS = new Set([12, 15, 18, 21, 24]);

/**
 * Whether `text` is nothing but a seed phrase: a BIP-39 English mnemonic, or
 * 25 lowercase words as a Monero mnemonic has (its wordlist isn't bundled).
 */
export function looksLikeMnemonic(text: string): boolean {
  const words = text.trim().toLowerCase().split(/\s+/);
  if (BIP39_LENGTHS.has(words.length) && words.every((w) => BIP39_WORDS.has(w))) return true;
  return words.length === 25 && words.every((w) => /^[a-z]{3,12}$/.test(w));
}

/**
 * What sensitive plaintext holds:
 *
 * - `wallet`: a Monero wallet backup, or a bare seed phrase.
 * - `ecash`: a NIP-60 Cashu wallet's private key (kind 17375) or ecash
 *   proofs (kind 7375), which are money to whoever reads them.
 * - `secret`: some other secret: a Nostr Wallet Connect URI (it spends from
 *   the wallet it connects), an nsec, or a seed phrase inside JSON.
 */
export type SensitivePlaintextType = 'wallet' | 'ecash' | 'secret';

/** `["privkey", …]`, as a NIP-60 wallet event's decrypted tag array has it. */
const NIP60_PRIVKEY_TAG = /\[\s*"privkey"\s*,/;

/** A Nostr Wallet Connect URI (NIP-47), which carries its spending secret. */
const NWC_URI = /nostr\+walletconnect:/i;

/** A bech32 nsec (NIP-19), the user's or anyone's private key. */
const NSEC = /nsec1[02-9ac-hj-np-z]{58}/i;

/** Every JSON string in `text`, unescaped where possible. */
function jsonStrings(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    try {
      out.push(JSON.parse(`"${match[1]}"`) as string);
    } catch {
      out.push(match[1]);
    }
  }
  return out;
}

/**
 * Which kind of sensitive data decrypted content looks like, if any.
 * Matches raw text rather than parsed JSON: changing a NIP-04 IV garbles the
 * first block of plaintext, so it may not parse, but the rest still leaks.
 */
export function sensitivePlaintextType(plaintext: string): SensitivePlaintextType | null {
  if (WALLET_KEYS.some((key) => hasJsonKey(plaintext, key))) return 'wallet';
  if (looksLikeMnemonic(plaintext)) return 'wallet';
  if (NIP60_PRIVKEY_TAG.test(plaintext) || hasJsonKey(plaintext, 'proofs')) return 'ecash';
  if (NWC_URI.test(plaintext) || NSEC.test(plaintext)) return 'secret';
  if (jsonStrings(plaintext).some(looksLikeMnemonic)) return 'secret';
  return null;
}

// ---------------------------------------------------------------------------
// What a never-remembered signature acts on
// ---------------------------------------------------------------------------

/** The event template as it will be signed. */
export interface PreviewEventTemplate {
  kind: number;
  content: string;
  tags: unknown;
  created_at: number;
}

/** What a never-remembered signature acts on, for the prompt to show. */
export type PreviewSignTarget =
  | { type: 'httpAuth'; url?: string; method?: string }
  | { type: 'blossomAuth'; action?: string; servers: string[]; hashes: string[] }
  | { type: 'relayAuth'; relay?: string }
  | { type: 'deletion'; ids: string[]; coordinates: string[]; kinds: number[] }
  | { type: 'nip46'; peer?: string }
  | { type: 'nwc'; wallet?: string }
  | { type: 'ecash' };

function stringTags(tags: unknown): string[][] {
  if (!Array.isArray(tags)) return [];
  return tags.filter((t): t is string[] => Array.isArray(t) && t.every((v) => typeof v === 'string'));
}

function first(tags: string[][], name: string): string | undefined {
  return tags.find(([n]) => n === name)?.[1];
}

function all(tags: string[][], name: string): string[] {
  return [...new Set(tags.flatMap(([n, v]) => (n === name && v ? [v] : [])))];
}

function getDTag(tags: unknown): string {
  return stringTags(tags).find(([n]) => n === 'd')?.[1] ?? '';
}

/** How many targets the prompt lists before "and N more". */
export const MAX_LISTED_TARGETS = 5;

/**
 * Describe what signing `template` would act on, for kinds in
 * {@link NEVER_REMEMBER_SIGN_KINDS}.
 */
export function describeSignTarget(template: PreviewEventTemplate): PreviewSignTarget | undefined {
  const tags = stringTags(template.tags);
  switch (template.kind) {
    case 27235:
      return { type: 'httpAuth', url: first(tags, 'u'), method: first(tags, 'method')?.toUpperCase() };
    case 24242:
      return { type: 'blossomAuth', action: first(tags, 't'), servers: all(tags, 'server'), hashes: all(tags, 'x') };
    case 22242:
      return { type: 'relayAuth', relay: first(tags, 'relay') };
    case 5:
      return {
        type: 'deletion',
        ids: all(tags, 'e'),
        coordinates: all(tags, 'a'),
        kinds: all(tags, 'k').map(Number).filter((k) => Number.isInteger(k) && k >= 0),
      };
    case 24133:
      return { type: 'nip46', peer: first(tags, 'p') };
    case 23194:
      return { type: 'nwc', wallet: first(tags, 'p') };
    default:
      return NIP60_WALLET_KINDS.has(template.kind) ? { type: 'ecash' } : undefined;
  }
}

// ---------------------------------------------------------------------------
// Destructive deletions
// ---------------------------------------------------------------------------

/** Event ids a deletion may target before they're not looked up. */
const MAX_LOOKUP_IDS = 20;

/**
 * What to look up before judging a kind 5 deletion: the events its `e` tags
 * target, to see whether any is a wallet record. Null if nothing.
 */
export function deletionLookupFilter(template: PreviewEventTemplate, pubkey: string): NostrFilter | null {
  if (template.kind !== 5) return null;
  const ids = all(stringTags(template.tags), 'e');
  if (ids.length === 0 || ids.length > MAX_LOOKUP_IDS) return null;
  return { ids, authors: [pubkey], limit: ids.length };
}

/**
 * Whether a kind 5 deletion targets a record that holds a wallet (a Monero
 * wallet backup or the Cashu wallet's events), by `a` coordinate, `k` kind,
 * or among `found`, the events looked up for its `e` tags.
 */
export function deletesSensitiveRecord(template: PreviewEventTemplate, found: NostrEvent[] = []): boolean {
  if (template.kind !== 5) return false;
  const tags = stringTags(template.tags);
  const ids = all(tags, 'e');
  const byCoordinate = all(tags, 'a').some((c) => {
    const [k, , ...d] = c.split(':');
    return isSensitiveRecord(Number(k), d.join(':'));
  });
  const byKind = all(tags, 'k').some((k) => NIP60_WALLET_KINDS.has(Number(k)));
  const byId = found.some((e) => ids.includes(e.id) && isSensitiveRecord(e.kind, e.kind === 30078 ? getDTag(e.tags) : null));
  return byCoordinate || byKind || byId;
}
