import workerUrl from './python.worker.ts?worker&url';

/**
 * Where Python runs.
 *
 * Pyodide gives Python its whole JavaScript realm (`import js`, `pyodide.code.run_js`,
 * and any JsProxy's `constructor`), and that can't be taken away reliably from
 * inside: references to JavaScript objects stay reachable from Python one way or
 * another, and `requests`, micropip and `pyodide.http` need them. Python is
 * project-controlled (a repository can ask the assistant to run its scripts), so
 * the realm itself must hold nothing of Shakespeare's.
 *
 * So the worker runs in an iframe sandboxed with only `allow-scripts`
 * (`public/python-sandbox.html`): an opaque origin, without Shakespeare's
 * IndexedDB (the filesystem, settings and keys), Cache Storage (the service
 * worker's precache), or anything else of its origin. It reaches the page only
 * through a MessagePort, whose messages the page checks (see `index.ts`).
 */
export interface PythonSandbox {
  post(message: unknown, transfer?: Transferable[]): void;
  /** Stop the worker, whatever it's doing. */
  terminate(): void;
}

export interface PythonSandboxHandlers {
  onMessage(data: unknown): void;
  /** The worker failed to start or crashed. */
  onError(message: string): void;
}

/** The page the sandbox runs in, served from `public/`. */
export const SANDBOX_PAGE = 'python-sandbox.html';

/** How long the worker may take to answer once its page has loaded. */
const START_TIMEOUT_MS = 30_000;

export async function createPythonSandbox(handlers: PythonSandboxHandlers): Promise<PythonSandbox> {
  // The dev server serves the worker as an ES module importing the app's other
  // modules by path, which an opaque origin can't load (and Chrome won't start
  // a module worker from a blob: URL there), so in development Python runs on
  // the app's origin. Builds are always sandboxed.
  if (import.meta.env.DEV) return createDevWorker(handlers);

  // The worker's bundle is a single classic script: sent as text, it becomes a
  // blob: worker inside the sandbox.
  const response = await fetch(workerUrl);
  if (!response.ok) throw new Error(`couldn't load the python worker (${response.status})`);
  const source = await response.text();

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  iframe.style.display = 'none';
  iframe.src = new URL(SANDBOX_PAGE, new URL(import.meta.env.BASE_URL, location.href)).href;

  const loaded = new Promise<void>((resolve, reject) => {
    iframe.addEventListener('load', () => resolve(), { once: true });
    iframe.addEventListener('error', () => reject(new Error("couldn't load the python sandbox")), { once: true });
  });
  document.body.appendChild(iframe);
  try {
    await loaded;
  } catch (error) {
    iframe.remove();
    throw error;
  }

  const channel = new MessageChannel();
  let fail = handlers.onError;
  const onWindowMessage = (event: MessageEvent) => {
    if (event.source !== iframe.contentWindow) return;
    const data = event.data as { type?: unknown; message?: unknown } | null;
    if (data?.type === 'python-sandbox:error') fail(String(data.message));
  };
  window.addEventListener('message', onWindowMessage);

  const sandbox: PythonSandbox = {
    post: (message, transfer = []) => channel.port1.postMessage(message, transfer),
    terminate: () => {
      window.removeEventListener('message', onWindowMessage);
      channel.port1.close();
      // Discarding the iframe's document terminates its worker.
      iframe.remove();
    },
  };

  // The sandbox's origin is opaque, so it can't be named; what's sent is the
  // worker's public code and the port.
  iframe.contentWindow!.postMessage({ type: 'python-sandbox:start', source }, '*', [channel.port2]);

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the python sandbox didn't start")), START_TIMEOUT_MS);
      fail = (message) => {
        clearTimeout(timer);
        reject(new Error(message));
      };
      channel.port1.onmessage = (event) => {
        if ((event.data as { ready?: unknown } | null)?.ready !== true) return;
        clearTimeout(timer);
        resolve();
      };
    });
  } catch (error) {
    sandbox.terminate();
    throw error;
  }
  fail = handlers.onError;
  channel.port1.onmessage = (event) => handlers.onMessage(event.data);
  return sandbox;
}

function createDevWorker(handlers: PythonSandboxHandlers): PythonSandbox {
  console.warn('python3 runs on the app origin in development; builds run it in a sandboxed iframe');
  const worker = new Worker(workerUrl, { type: 'module' });
  const channel = new MessageChannel();
  channel.port1.onmessage = (event) => handlers.onMessage(event.data);
  worker.onerror = (event) => handlers.onError(event.message || 'python worker crashed');
  worker.postMessage({ type: 'python-sandbox:port' }, [channel.port2]);
  return {
    post: (message, transfer = []) => channel.port1.postMessage(message, transfer),
    terminate: () => {
      channel.port1.close();
      worker.terminate();
    },
  };
}
