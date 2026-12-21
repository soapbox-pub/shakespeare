import { dirname, join, normalize } from 'path-browserify';

import type { JSRuntimeFS } from './JSRuntime';

/**
 * Keeping reads inside a project.
 *
 * Projects are untrusted (anyone can share a repository to clone), but live in
 * the same filesystem as every other project. The build and the preview read
 * project files on their own, and what they read can end up in the preview,
 * which runs the project's code. So every path they read must stay inside the
 * project: no absolute paths or `../` leading out of it, and no symbolic links
 * pointing out of it.
 */

/** Most symbolic links followed while resolving one path, as Linux's ELOOP. */
const MAX_SYMLINKS = 40;

export class PathEscapeError extends Error {
  constructor(path: string, root: string) {
    super(`${path} is outside ${root}`);
    this.name = 'PathEscapeError';
  }
}

/** Whether normalized absolute `path` is `root` or inside it. */
export function isInside(path: string, root: string): boolean {
  const r = trimSlash(normalize(root));
  const p = trimSlash(normalize(path));
  return r === '/' || p === r || p.startsWith(r + '/');
}

function trimSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/** A symbolic link is neither a file nor a directory to lstat. */
async function lstatKind(fs: JSRuntimeFS, path: string): Promise<'file' | 'dir' | 'link' | 'missing'> {
  let st;
  try {
    st = await fs.lstat(path);
  } catch {
    return 'missing';
  }
  if (st.isDirectory()) return 'dir';
  if (st.isFile()) return 'file';
  const link = st as { isSymbolicLink?: () => boolean };
  if (typeof link.isSymbolicLink === 'function' && !link.isSymbolicLink()) return 'file';
  return 'link';
}

/**
 * The real path of `path` (absolute), following symbolic links one component
 * at a time, as long as every step stays inside `root`. Throws PathEscapeError
 * if the path or any link along it leads outside. A path that doesn't exist
 * resolves as far as it can, so callers get ENOENT from reading it, not an
 * escape.
 */
export async function realpathInside(fs: JSRuntimeFS, root: string, path: string): Promise<string> {
  const base = trimSlash(normalize(root));
  let target = normalize(path);
  if (!isInside(target, base)) throw new PathEscapeError(path, base);

  let links = 0;
  // Resolve component by component, restarting when a link is replaced.
  for (;;) {
    const rest = target === base ? [] : target.slice(base === '/' ? 1 : base.length + 1).split('/').filter(Boolean);
    let current = base;
    let replaced = false;
    for (let i = 0; i < rest.length; i++) {
      const next = join(current, rest[i]);
      const kind = await lstatKind(fs, next);
      if (kind !== 'link') {
        current = next;
        if (kind === 'missing') {
          // Nothing more to resolve: the remainder doesn't exist.
          current = join(current, ...rest.slice(i + 1));
          break;
        }
        continue;
      }
      if (++links > MAX_SYMLINKS) throw new Error(`Too many symbolic links: ${path}`);
      const link = await fs.readlink(next);
      const resolved = normalize(link.startsWith('/') ? link : join(dirname(next), link));
      if (!isInside(resolved, base)) throw new PathEscapeError(path, base);
      target = normalize(join(resolved, ...rest.slice(i + 1)));
      if (!isInside(target, base)) throw new PathEscapeError(path, base);
      replaced = true;
      break;
    }
    if (!replaced) return current;
  }
}

/** Read a file at `path` (absolute) only if it's inside `root`, links and all. */
export async function readFileInside(fs: JSRuntimeFS, root: string, path: string): Promise<Uint8Array>;
export async function readFileInside(fs: JSRuntimeFS, root: string, path: string, encoding: 'utf8'): Promise<string>;
export async function readFileInside(fs: JSRuntimeFS, root: string, path: string, encoding?: 'utf8'): Promise<Uint8Array | string> {
  const real = await realpathInside(fs, root, path);
  return encoding ? fs.readFile(real, encoding) : fs.readFile(real);
}

/** stat `path` (absolute) only if it's inside `root`; undefined if it's missing or outside. */
export async function statInside(
  fs: JSRuntimeFS,
  root: string,
  path: string,
): Promise<{ path: string; isFile(): boolean; isDirectory(): boolean } | undefined> {
  try {
    const real = await realpathInside(fs, root, path);
    const st = await fs.stat(real);
    return { path: real, isFile: () => st.isFile(), isDirectory: () => st.isDirectory() };
  } catch {
    return undefined;
  }
}

/** A file found by {@link listFilesInside}. */
export interface FileInside {
  /** Path relative to the directory listed, with `/` between components */
  path: string;
  /** Its last component */
  name: string;
  /** Where its contents really are (absolute, links resolved) */
  real: string;
}

/**
 * Every file under `dir` (absolute), following only links that stay inside
 * `root` (others are skipped with a warning), sorted by path. A link to a
 * directory it's already in is skipped, so links can't make it loop. `skip` leaves out entries by
 * name, directories with all under them. Throws PathEscapeError if `dir`
 * itself leads outside `root`, and the error of reading `dir` if it can't be.
 */
export async function listFilesInside(
  fs: JSRuntimeFS,
  root: string,
  dir: string,
  options?: { skip?: (name: string, isDirectory: boolean) => boolean },
): Promise<FileInside[]> {
  const files: FileInside[] = [];
  // The directories being listed, outermost first: a link back to one would loop.
  const walk = async (realDir: string, prefix: string, ancestors: Set<string>): Promise<void> => {
    if (ancestors.has(realDir)) return;
    const within = new Set(ancestors).add(realDir);
    const names = [...await fs.readdir(realDir)].sort();
    for (const name of names) {
      const child = join(realDir, name);
      let real: string;
      try {
        real = await realpathInside(fs, root, child);
      } catch (error) {
        console.warn(`Skipping ${child}:`, error instanceof Error ? error.message : error);
        continue;
      }
      const st = await fs.stat(real).catch(() => undefined);
      if (!st) continue;
      const path = prefix ? `${prefix}/${name}` : name;
      if (st.isDirectory()) {
        if (options?.skip?.(name, true)) continue;
        await walk(real, path, within);
      } else if (st.isFile()) {
        if (options?.skip?.(name, false)) continue;
        files.push({ path, name, real });
      }
    }
  };
  await walk(await realpathInside(fs, root, dir), '', new Set());
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * Copy the tree at `source` into `target`, following only links that stay
 * inside `root` (others are skipped with a warning): a link inside is copied
 * as what it points to. A link to a directory being copied is skipped, so
 * links can't make it loop. `skip` leaves out entries by name.
 */
export async function copyTreeInside(
  fs: JSRuntimeFS,
  root: string,
  source: string,
  target: string,
  options?: { skip?: (name: string) => boolean },
): Promise<void> {
  // The directories being copied, outermost first: a link back to one would loop.
  const copy = async (from: string, to: string, ancestors: Set<string>): Promise<void> => {
    let real: string;
    try {
      real = await realpathInside(fs, root, from);
    } catch (error) {
      console.warn(`Skipping ${from}:`, error instanceof Error ? error.message : error);
      return;
    }
    const st = await fs.stat(real).catch(() => undefined);
    if (!st) return;
    if (st.isDirectory()) {
      if (ancestors.has(real)) return;
      const within = new Set(ancestors).add(real);
      await fs.mkdir(to, { recursive: true }).catch(() => {});
      for (const name of await fs.readdir(real)) {
        if (options?.skip?.(name)) continue;
        await copy(join(real, name), join(to, name), within);
      }
    } else if (st.isFile()) {
      await fs.writeFile(to, await fs.readFile(real));
    }
  };
  await copy(source, target, new Set());
}

/**
 * Remove `path` and everything under it without following symbolic links, so
 * a link inside (or `path` itself being one) can't make it delete elsewhere.
 */
export async function removeTree(fs: JSRuntimeFS, path: string): Promise<void> {
  const kind = await lstatKind(fs, path);
  if (kind === 'missing') return;
  if (kind !== 'dir') {
    await fs.unlink(path);
    return;
  }
  for (const name of await fs.readdir(path)) {
    await removeTree(fs, join(path, name));
  }
  await fs.rmdir(path);
}
