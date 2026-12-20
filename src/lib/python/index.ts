import { dirname, join } from 'path-browserify';

import type { JSRuntimeFS } from '../JSRuntime';
import { isInside, realpathInside } from '../projectPath';
import type { PythonMode, PythonRequest, PythonResult } from './runPython';
import { createPythonSandbox, type PythonSandbox } from './sandbox';

export { PYTHON_VERSION } from './runPython';

const SKIP_DIRS = new Set(['node_modules', '.git']);
/** How long a script may run, once the interpreter and its packages are loaded. */
const RUN_TIMEOUT_MS = 120_000;

type WorkerReply = { id: number; started?: true; result?: PythonResult; error?: string };

interface Pending {
  resolve: (result: PythonResult) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

let sandbox: Promise<PythonSandbox> | undefined;
let nextId = 0;
const pending = new Map<number, Pending>();
/** What the worker holds of each root: file path -> modification stamp. */
const synced = new Map<string, Map<string, string>>();
let queue: Promise<unknown> = Promise.resolve();

/** Stop the worker, failing whatever it was running. The next run starts a fresh interpreter. */
function stopWorker(error: Error): void {
  const stopping = sandbox;
  sandbox = undefined;
  stopping?.then((s) => s.terminate(), () => {});
  synced.clear();
  for (const request of pending.values()) {
    clearTimeout(request.timer);
    request.reject(error);
  }
  pending.clear();
}

/** Python's worker, in a sandbox with an opaque origin (see sandbox.ts). */
function getSandbox(): Promise<PythonSandbox> {
  if (!sandbox) {
    const starting = createPythonSandbox({
      onMessage: (data) => onReply(data as WorkerReply),
      onError: (message) => stopWorker(new Error(message || 'python worker crashed')),
    });
    sandbox = starting;
    starting.catch(() => {
      if (sandbox === starting) sandbox = undefined;
    });
  }
  return sandbox;
}

function onReply(reply: WorkerReply): void {
  const { id, started, result, error } = reply ?? {};
  const request = typeof id === 'number' ? pending.get(id) : undefined;
  if (!request) return;
  if (started) {
    request.timer = setTimeout(
      () => stopWorker(new TimeoutError(`timed out after ${RUN_TIMEOUT_MS / 1000} seconds`)),
      RUN_TIMEOUT_MS,
    );
    return;
  }
  clearTimeout(request.timer);
  pending.delete(id);
  if (error !== undefined) request.reject(new Error(String(error)));
  else request.resolve(result!);
}

class TimeoutError extends Error {}

async function post(request: PythonRequest): Promise<PythonResult> {
  const worker = await getSandbox();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.post({ id, request });
  });
}

/**
 * List a root's files with a stamp that changes whenever a file is written, and its directories.
 * Symbolic links aren't followed (a project's could lead anywhere in the VFS), so Python doesn't see them.
 */
async function listFiles(fs: JSRuntimeFS, dir: string, stamps: Map<string, string>, dirs: string[]): Promise<void> {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch {
    return;
  }
  dirs.push(dir);
  for (const name of names) {
    const path = join(dir, name);
    const entry = await fs.lstat(path).catch(() => undefined);
    if (!entry) continue;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(name)) await listFiles(fs, path, stamps, dirs);
    } else if (entry.isFile()) {
      const stat = entry;
      // Without an mtime, a unique stamp makes the file count as changed.
      stamps.set(path, stat.mtimeMs === undefined ? `?${nextId++}` : `${stat.mtimeMs}:${stat.size}`);
    }
  }
}

async function listRoots(fs: JSRuntimeFS, roots: string[]): Promise<{ stamps: Map<string, Map<string, string>>; dirs: string[] }> {
  const stamps = new Map<string, Map<string, string>>();
  const dirs: string[] = [];
  for (const root of roots) {
    const files = new Map<string, string>();
    await listFiles(fs, root, files, dirs);
    stamps.set(root, files);
  }
  return { stamps, dirs };
}

export interface PythonOptions {
  /** Directories the script can see and write to (the project and /tmp). */
  roots: string[];
  cwd: string;
  mode: PythonMode;
  argv: string[];
  stdin?: string;
  /** CORS proxy URL template for the script's HTTP requests. */
  corsProxy?: string;
}

/**
 * Run Python over the virtual filesystem.
 *
 * Runs CPython (Pyodide, loaded from a CDN on first use) in a Web Worker.
 * The roots are mirrored into the interpreter's filesystem, sending only what
 * changed since the last run, and whatever the script writes under them is
 * written back. Packages the script imports are installed automatically when
 * Pyodide provides them.
 */
export function python(fs: JSRuntimeFS, options: PythonOptions): Promise<Pick<PythonResult, 'stdout' | 'stderr' | 'exitCode'>> {
  const result = queue.then(() => runPython(fs, options));
  queue = result.catch(() => {});
  return result;
}

async function runPython(fs: JSRuntimeFS, options: PythonOptions): Promise<Pick<PythonResult, 'stdout' | 'stderr' | 'exitCode'>> {
  const { roots } = options;
  const { stamps, dirs } = await listRoots(fs, roots);

  const full = roots.some((root) => !synced.has(root));
  const changed: Record<string, Uint8Array> = {};
  const removed: string[] = [];
  for (const [root, files] of stamps) {
    const previous = full ? undefined : synced.get(root);
    for (const [path, stamp] of files) {
      if (previous?.get(path) !== stamp) changed[path] = await fs.readFile(path);
    }
    if (previous) removed.push(...[...previous.keys()].filter((path) => !files.has(path)));
  }
  for (const root of roots) synced.delete(root);

  let result: PythonResult;
  try {
    result = await post({ ...options, dirs, changed, removed, full });
  } catch (error) {
    if (error instanceof TimeoutError) return { stdout: '', stderr: `python3: ${error.message}\n`, exitCode: 124 };
    throw error;
  }

  const stderr = [String(result.stderr ?? '')];
  try {
    // The worker runs project-controlled code, so what it asks to change is
    // checked: only paths under the roots, and not through a symbolic link
    // that leads out of them.
    const inRoots = async (path: unknown): Promise<boolean> => {
      if (typeof path !== 'string' || !path.startsWith('/')) return false;
      const root = roots.find((root) => isInside(path, root));
      if (!root || isRootItself(path, root)) return false;
      try {
        await realpathInside(fs, root, path);
        return true;
      } catch {
        return false;
      }
    };
    const refused: string[] = [];
    const allowed = async <T>(items: T[], pathOf: (item: T) => unknown): Promise<T[]> => {
      const ok: T[] = [];
      for (const item of Array.isArray(items) ? items : []) {
        if (await inRoots(pathOf(item))) ok.push(item);
        else refused.push(String(pathOf(item)));
      }
      return ok;
    };
    const mkdirs = await allowed(result.mkdirs, (dir) => dir);
    const writes = await allowed(Object.entries(result.writes ?? {}), ([path]) => path);
    const deletes = await allowed(result.deletes, (path) => path);
    const rmdirs = await allowed(result.rmdirs, (dir) => dir);
    if (refused.length > 0) stderr.push(`python3: not written back (outside the project and /tmp): ${refused.join(', ')}\n`);

    for (const dir of mkdirs) await fs.mkdir(dir, { recursive: true });
    for (const [path, data] of writes) {
      if (!ArrayBuffer.isView(data)) continue;
      await fs.mkdir(dirname(path), { recursive: true });
      // The directories made may be links; check again now that they exist.
      if (!(await inRoots(path))) continue;
      await fs.writeFile(path, data);
    }
    for (const path of deletes) await fs.unlink(path).catch(() => {});
    for (const dir of [...rmdirs].reverse()) await fs.rmdir(dir).catch(() => {});
    // The worker now holds exactly what the roots contain.
    const after = await listRoots(fs, roots);
    for (const [root, files] of after.stamps) synced.set(root, files);
  } catch (error) {
    stderr.push(`python3: writing files back failed: ${error instanceof Error ? error.message : String(error)}\n`);
  }

  return { stdout: String(result.stdout ?? ''), stderr: stderr.join(''), exitCode: Number(result.exitCode) };
}

function isRootItself(path: string, root: string): boolean {
  return isInside(root, path);
}
