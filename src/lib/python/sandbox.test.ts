import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./python.worker.ts?worker&url', () => ({ default: '/assets/python.worker-test.js' }));

import { createPythonSandbox } from './sandbox';

describe('createPythonSandbox', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('starts the worker in an iframe with an opaque origin', async () => {
    vi.stubEnv('DEV', false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('/* worker */')));
    const onMessage = vi.fn();

    const starting = createPythonSandbox({ onMessage, onError: vi.fn() });
    await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    const iframe = document.querySelector('iframe')!;

    // allow-scripts only: without allow-same-origin the page and its worker
    // get an opaque origin, away from Shakespeare's storage.
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');
    expect(new URL(iframe.src).pathname).toBe('/python-sandbox.html');

    const send = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {});
    iframe.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    const [message, target, transfer] = send.mock.calls[0] as unknown as [unknown, string, MessagePort[]];
    expect(message).toEqual({ type: 'python-sandbox:start', source: '/* worker */' });
    expect(target).toBe('*');

    // The worker answers on the port once it has it.
    const [port] = transfer;
    port.postMessage({ ready: true });
    const sandbox = await starting;

    port.postMessage({ id: 1, result: 'x' });
    await vi.waitFor(() => expect(onMessage).toHaveBeenCalledWith({ id: 1, result: 'x' }));

    sandbox.terminate();
    expect(document.querySelector('iframe')).toBeNull();
    port.close();
  });

  it('ignores errors from other windows, and fails if the sandbox reports one before starting', async () => {
    vi.stubEnv('DEV', false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('/* worker */')));
    const starting = createPythonSandbox({ onMessage: vi.fn(), onError: vi.fn() });
    await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    const iframe = document.querySelector('iframe')!;
    const send = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {});
    iframe.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(send).toHaveBeenCalled());

    window.dispatchEvent(new MessageEvent('message', { data: { type: 'python-sandbox:error', message: 'spoofed' }, source: window }));
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'python-sandbox:error', message: 'no worker' }, source: iframe.contentWindow }));
    await expect(starting).rejects.toThrow('no worker');
    expect(document.querySelector('iframe')).toBeNull();
  });
});
