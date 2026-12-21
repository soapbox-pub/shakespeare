import { basename, dirname, join, normalize } from 'path-browserify';

import type { DirectoryEntry, JSRuntimeFS } from './JSRuntime';
import { PathEscapeError, isInside, realpathInside } from './projectPath';

export interface ContainedFSOptions {
  /** The project the assistant works in */
  projectRoot: string;
  /** Default: /projects */
  projectsPath?: string;
  /** Default: /tmp */
  tmpPath?: string;
}

/** A write refused because the path, or a symbolic link along it, leads out of where it may write. */
export class WriteEscapeError extends Error {
  readonly code = 'EACCES';

  constructor(readonly path: string, readonly root: string | undefined) {
    super(
      root
        ? `EACCES: permission denied, ${path} leads out of ${root} through a symbolic link`
        : `EACCES: permission denied, writes are only allowed in the project and /tmp: ${path}`,
    );
    this.name = 'WriteEscapeError';
  }
}

/**
 * The filesystem as the assistant's tools see it: reads go anywhere, as
 * before, but every write, delete, rename, new directory or new link lands
 * only where its path says, never through a symbolic link that leads
 * elsewhere.
 *
 * A path is written in the area it names: the project, /tmp, or another
 * project named by its own path. Each component is resolved with lstat and
 * readlink, and links are followed only while they stay in that area
 * (`realpathInside`), so a project's `src/x` that links to another project's
 * file, or anywhere else, can't be written through. The write then goes to
 * the resolved path. Deleting, renaming or replacing a link acts on the link
 * itself (its parent directories are resolved, not its target), as in POSIX.
 */
export class ContainedFS implements JSRuntimeFS {
  private projectRoot: string;
  private projectsPath: string;
  private tmpPath: string;

  constructor(private fs: JSRuntimeFS, options: ContainedFSOptions) {
    this.projectRoot = normalize(options.projectRoot);
    this.projectsPath = normalize(options.projectsPath ?? '/projects');
    this.tmpPath = normalize(options.tmpPath ?? '/tmp');
  }

  /** The area `path` may be written in, or undefined if none. */
  private rootOf(path: string): string | undefined {
    if (isInside(path, this.projectRoot)) return this.projectRoot;
    if (isInside(path, this.tmpPath)) return this.tmpPath;
    if (isInside(path, this.projectsPath)) {
      const rest = path.slice(this.projectsPath.length).split('/').filter(Boolean);
      // The projects directory itself isn't a project.
      if (rest.length > 0) return join(this.projectsPath, rest[0]);
    }
    return undefined;
  }

  /**
   * Where a write to `path` really goes. With `followLast`, the final
   * component is resolved too (writing a file's contents); without, only its
   * parent is (acting on the entry itself: unlink, rmdir, rename, symlink).
   */
  private async resolve(path: string, followLast: boolean): Promise<string> {
    const target = normalize(path);
    const root = this.rootOf(target);
    if (!root) throw new WriteEscapeError(path, undefined);
    try {
      if (followLast || target === root) return await realpathInside(this.fs, root, target);
      const parent = await realpathInside(this.fs, root, dirname(target));
      return join(parent, basename(target));
    } catch (error) {
      if (error instanceof PathEscapeError) throw new WriteEscapeError(path, root);
      throw error;
    }
  }

  readFile(path: string): Promise<Uint8Array<ArrayBufferLike>>;
  readFile(path: string, options: 'utf8'): Promise<string>;
  readFile(path: string, options: string): Promise<string>;
  readFile(path: string, options: { encoding: 'utf8' }): Promise<string>;
  readFile(path: string, options: { encoding: string }): Promise<string>;
  readFile(path: string, options?: string | { encoding?: string }): Promise<string | Uint8Array<ArrayBufferLike>>;
  readFile(path: string, options?: string | { encoding?: string }): Promise<string | Uint8Array<ArrayBufferLike>> {
    return this.fs.readFile(path, options);
  }

  async writeFile(path: string, data: string | Uint8Array<ArrayBufferLike>, options?: string | { encoding?: string }): Promise<void> {
    return this.fs.writeFile(await this.resolve(path, true), data, options);
  }

  readdir(path: string): Promise<string[]>;
  readdir(path: string, options: { withFileTypes: true }): Promise<DirectoryEntry[]>;
  readdir(path: string, options?: { withFileTypes?: boolean }): Promise<string[] | DirectoryEntry[]>;
  readdir(path: string, options?: { withFileTypes?: boolean }): Promise<string[] | DirectoryEntry[]> {
    return this.fs.readdir(path, options);
  }

  async mkdir(path: string, options?: { recursive?: boolean }): Promise<void> {
    // Making parents follows the links along the way, so they're resolved too.
    return this.fs.mkdir(await this.resolve(path, options?.recursive === true), options);
  }

  stat(path: string) {
    return this.fs.stat(path);
  }

  lstat(path: string) {
    return this.fs.lstat(path);
  }

  async unlink(path: string): Promise<void> {
    return this.fs.unlink(await this.resolve(path, false));
  }

  async rmdir(path: string): Promise<void> {
    return this.fs.rmdir(await this.resolve(path, false));
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    const from = await this.resolve(oldPath, false);
    const to = await this.resolve(newPath, false);
    return this.fs.rename(from, to);
  }

  readlink(path: string): Promise<string> {
    return this.fs.readlink(path);
  }

  async symlink(target: string, path: string): Promise<void> {
    // Making a link writes nothing through it; writes through it are checked when they happen.
    return this.fs.symlink(target, await this.resolve(path, false));
  }
}

/** `fs` with writes contained, as the assistant's tools use it (see ContainedFS). */
export function containWrites(fs: JSRuntimeFS, options: ContainedFSOptions): JSRuntimeFS {
  return fs instanceof ContainedFS ? fs : new ContainedFS(fs, options);
}
