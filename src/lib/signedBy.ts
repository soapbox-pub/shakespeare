import type { NostrEvent } from '@nostrify/nostrify';

/**
 * Throw unless `event` was signed by `pubkey`, the logged-in account.
 *
 * A NIP-07 extension or a bunker signs with whatever account it is on, which
 * can change under a login (an extension switched to another account, a
 * bunker that answers for a different key). Publishing what comes back would
 * put the event out under someone else's name, or replace their records.
 */
export function assertSignedBy(event: NostrEvent, pubkey: string): void {
  if (event.pubkey !== pubkey) {
    throw new Error(
      'The signer signed with a different account than the one you are logged in with. ' +
      'Switch your signer back to that account, or log in with the one it is on.',
    );
  }
}
