import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useCurrentUser } from './useCurrentUser';
import { usePreviewSignerRpc } from './usePreviewSignerRpc';

vi.mock('./useCurrentUser');

const query = vi.fn();
vi.mock('@nostrify/react', () => ({ useNostr: () => ({ nostr: { query } }) }));

const PK = 'a'.repeat(64);
const PEER = 'b'.repeat(64);

const signer = {
  getPublicKey: vi.fn(async () => PK),
  signEvent: vi.fn(async (t: object) => ({ ...t, id: 'id', pubkey: PK, sig: 'sig' })),
  nip44: { encrypt: vi.fn(), decrypt: vi.fn() },
};

function setup() {
  return renderHook(() => usePreviewSignerRpc('project'));
}

/** Start an RPC call, wait for its prompt, and answer it. */
async function answer(
  result: ReturnType<typeof setup>['result'],
  call: Promise<unknown>,
  decision: { allowed: boolean; remember: boolean },
) {
  await waitFor(() => expect(result.current.pendingPrompt).not.toBeNull());
  const prompt = result.current.pendingPrompt!;
  act(() => result.current.resolvePrompt(decision));
  return { prompt, call };
}

describe('usePreviewSignerRpc', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    query.mockResolvedValue([]);
    vi.mocked(useCurrentUser).mockReturnValue({ user: { pubkey: PK, signer } } as unknown as ReturnType<typeof useCurrentUser>);
  });

  it('never offers Remember for NIP-98 HTTP auth, and asks again next time', async () => {
    const { result } = setup();
    const event = { kind: 27235, tags: [['u', 'https://ai.example/v1/chat'], ['method', 'POST']], content: '' };

    const first = result.current.onRpc('nostr.signEvent', { event });
    const { prompt } = await answer(result, first, { allowed: true, remember: true });
    await first;
    expect(prompt.rememberable).toBe(false);
    expect(prompt.target).toEqual({ type: 'httpAuth', url: 'https://ai.example/v1/chat', method: 'POST' });

    const second = result.current.onRpc('nostr.signEvent', { event });
    await answer(result, second, { allowed: true, remember: true });
    await second;
    expect(signer.signEvent).toHaveBeenCalledTimes(2);
  });

  it('remembers ordinary kinds', async () => {
    const { result } = setup();
    const event = { kind: 1, tags: [], content: 'hi' };
    const first = result.current.onRpc('nostr.signEvent', { event });
    const { prompt } = await answer(result, first, { allowed: true, remember: true });
    await first;
    expect(prompt.rememberable).toBe(true);
    await result.current.onRpc('nostr.signEvent', { event });
    expect(result.current.pendingPrompt).toBeNull();
    expect(signer.signEvent).toHaveBeenCalledTimes(2);
  });

  it('flags a deletion of a wallet backup found by id as destructive', async () => {
    const id = 'c'.repeat(64);
    query.mockResolvedValue([{ id, kind: 30078, pubkey: PK, tags: [['d', 'ditto.pub/monero-wallet']], content: '', created_at: 0, sig: '' }]);
    const { result } = setup();
    const call = result.current.onRpc('nostr.signEvent', { event: { kind: 5, tags: [['e', id]], content: '' } });
    const { prompt } = await answer(result, call, { allowed: false, remember: false });
    await expect(call).rejects.toThrow('User rejected');
    expect(prompt.destructive).toBe(true);
    expect(prompt.rememberable).toBe(false);
  });

  it('asks every time before returning a decrypted secret, even with a remembered grant', async () => {
    signer.nip44.decrypt.mockResolvedValue(JSON.stringify({ nwc: 'nostr+walletconnect://x?secret=y' }));
    const { result } = setup();

    // Grant decrypting messages with others, remembered.
    const first = result.current.onRpc('nostr.nip44.decrypt', { pubkey: PEER, ciphertext: 'c' });
    await answer(result, first, { allowed: true, remember: true });
    // Then the plaintext holds a secret: asked again, without Remember.
    await waitFor(() => expect(result.current.pendingPrompt?.secret).toBe('secret'));
    expect(result.current.pendingPrompt!.rememberable).toBe(false);
    act(() => result.current.resolvePrompt({ allowed: false, remember: true }));
    await expect(first).rejects.toThrow('User rejected');

    // The grant still covers the first question, but the secret is asked about again.
    const second = result.current.onRpc('nostr.nip44.decrypt', { pubkey: PEER, ciphertext: 'c' });
    const { prompt } = await answer(result, second, { allowed: true, remember: false });
    expect(prompt.secret).toBe('secret');
    await expect(second).resolves.toContain('walletconnect');
  });

  it('returns ordinary plaintext under a remembered grant without asking', async () => {
    signer.nip44.decrypt.mockResolvedValue('hello');
    const { result } = setup();
    const first = result.current.onRpc('nostr.nip44.decrypt', { pubkey: PEER, ciphertext: 'c' });
    await answer(result, first, { allowed: true, remember: true });
    await expect(first).resolves.toBe('hello');
    await expect(result.current.onRpc('nostr.nip44.decrypt', { pubkey: PEER, ciphertext: 'c' })).resolves.toBe('hello');
  });
});
