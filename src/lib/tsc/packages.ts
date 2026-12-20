import semver from 'semver';

import { extractTarGz } from './tar';

/** An entry in package-lock.json's `packages` map. */
export interface LockEntry {
  name?: string;
  version?: string;
  resolved?: string;
  integrity?: string;
  link?: boolean;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

export interface PackageLock {
  packages?: Record<string, LockEntry>;
}

/** Where to download a package from. */
export interface PackageSource {
  resolved: string;
  integrity?: string;
}

/**
 * The files of a package that matter to the compiler. `files` holds the text of
 * declaration/source files and every package.json. `stubs` lists JavaScript files
 * by path only: TypeScript checks that they exist but never reads them unless
 * `allowJs` reaches into node_modules.
 */
export interface PackageFiles {
  files: Record<string, string>;
  stubs: string[];
}

export interface PackageCache {
  get(key: string): Promise<PackageFiles | undefined>;
  put(key: string, value: PackageFiles): Promise<void>;
}

const TYPE_FILE = /\.(d\.[mc]?ts|[mc]?ts|tsx)$/;
const JS_FILE = /\.([mc]?js|jsx)$/;

/** Keep what the type checker can read from a dependency. */
export function selectTypeFiles(path: string): 'text' | 'stub' | undefined {
  if (path === 'package.json' || path.endsWith('/package.json')) return 'text';
  if (TYPE_FILE.test(path)) return 'text';
  if (JS_FILE.test(path)) return 'stub';
  return undefined;
}

/** Keep the compiler itself and its standard library declarations. */
export function selectCompilerFiles(path: string): 'text' | 'stub' | undefined {
  if (path === 'package.json' || path === 'lib/typescript.js') return 'text';
  if (/^lib\/lib\.[^/]+\.d\.ts$/.test(path)) return 'text';
  return undefined;
}

const ALGORITHMS: Record<string, string> = { sha512: 'SHA-512', sha384: 'SHA-384', sha256: 'SHA-256', sha1: 'SHA-1' };
const STRENGTH = ['sha512', 'sha384', 'sha256', 'sha1'];

/**
 * Check `data` against an SRI string, using its strongest supported hash.
 * An integrity string with no hash we can check is a failure, not a pass.
 * Without `required`, a missing integrity is accepted (some lockfiles lack it).
 */
export async function verifyIntegrity(
  data: Uint8Array,
  integrity: string | undefined,
  url: string,
  required = false,
): Promise<void> {
  if (!integrity?.trim()) {
    if (required) throw new Error(`no integrity to check ${url} against`);
    return;
  }
  const candidates = integrity.trim().split(/\s+/)
    .map((candidate) => candidate.match(/^(sha512|sha384|sha256|sha1)-([A-Za-z0-9+/]+={0,2})$/))
    .filter((match): match is RegExpMatchArray => match !== null)
    .sort((a, b) => STRENGTH.indexOf(a[1]) - STRENGTH.indexOf(b[1]));
  if (!candidates.length) throw new Error(`unsupported integrity for ${url}`);

  const strongest = candidates.filter((match) => match[1] === candidates[0][1]);
  const digest = new Uint8Array(await crypto.subtle.digest(ALGORITHMS[strongest[0][1]], data as BufferSource));
  let binary = '';
  for (const byte of digest) binary += String.fromCharCode(byte);
  const actual = btoa(binary);
  if (!strongest.some((match) => match[2] === actual)) throw new Error(`integrity check failed for ${url}`);
}

/** Only download over https; never from the app's own origin, `data:`, `blob:` or plain http. */
export function assertHttpsUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`invalid package URL: ${url}`);
  }
  if (parsed.protocol !== 'https:') throw new Error(`refusing to fetch package over ${parsed.protocol} (${url})`);
  return parsed;
}

/**
 * Download a tarball, verify it, and keep the selected files. Nothing in it is
 * ever evaluated here: callers decide what to do with the text.
 */
export async function fetchPackage(
  source: PackageSource,
  select: (path: string) => 'text' | 'stub' | undefined,
  options: { requireIntegrity?: boolean } = {},
): Promise<PackageFiles> {
  assertHttpsUrl(source.resolved);
  const response = await fetch(source.resolved, { credentials: 'omit' });
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText} fetching ${source.resolved}`);
  }
  const data = new Uint8Array(await response.arrayBuffer());
  await verifyIntegrity(data, source.integrity, source.resolved, options.requireIntegrity);

  const decoder = new TextDecoder();
  const result: PackageFiles = { files: {}, stubs: [] };
  for (const entry of await extractTarGz(data)) {
    const kind = select(entry.path);
    if (kind === 'text') result.files[entry.path] = decoder.decode(entry.data);
    else if (kind === 'stub') result.stubs.push(entry.path);
  }
  return result;
}

/** The only place the TypeScript compiler is ever downloaded from. */
export const NPM_REGISTRY = 'https://registry.npmjs.org';

/** A TypeScript release, as the npm registry describes it. */
export interface CompilerRelease {
  version: string;
  /** Always `${NPM_REGISTRY}/typescript/-/typescript-<version>.tgz`. */
  resolved: string;
  /** The registry's sha512 for the tarball. */
  integrity: string;
}

/** TypeScript 7 is native code; only releases before it can run in a worker. */
function isJavaScriptCompiler(version: string): boolean {
  return semver.major(version) < 7;
}

/**
 * Find the TypeScript release to run for `spec` (an exact version or a range),
 * from the npm registry alone. The tarball URL is built here and the integrity
 * comes from the registry's metadata, so nothing a project supplies decides
 * what code runs: its lockfile and package.json only choose a version.
 */
export function resolveCompiler(spec: string): Promise<CompilerRelease | undefined> {
  let resolved = compilerResolutions.get(spec);
  if (!resolved) {
    resolved = lookUpCompiler(spec);
    compilerResolutions.set(spec, resolved);
    resolved.then((release) => { if (!release) compilerResolutions.delete(spec); }, () => compilerResolutions.delete(spec));
  }
  return resolved;
}

const compilerResolutions = new Map<string, Promise<CompilerRelease | undefined>>();

async function lookUpCompiler(spec: string): Promise<CompilerRelease | undefined> {
  const exact = semver.valid(spec);
  if (!exact && semver.validRange(spec) === null) return undefined;

  const response = await fetch(`${NPM_REGISTRY}/typescript`, {
    headers: { Accept: 'application/vnd.npm.install-v1+json' },
    credentials: 'omit',
  });
  if (!response.ok) return undefined;
  const packument: Packument = await response.json();
  const versions = Object.keys(packument.versions ?? {})
    .filter((version) => semver.valid(version) === version && isJavaScriptCompiler(version));

  let version: string | null;
  if (exact) {
    version = versions.includes(exact) ? exact : null;
  } else {
    const latest = packument['dist-tags']?.latest;
    version = latest && versions.includes(latest) && semver.satisfies(latest, spec)
      ? latest
      : semver.maxSatisfying(versions, spec);
  }
  if (!version) return undefined;

  const integrity = packument.versions?.[version]?.dist?.integrity;
  if (typeof integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(integrity)) return undefined;

  return { version, resolved: compilerTarball(version), integrity };
}

/** The registry's tarball URL for a TypeScript version. */
export function compilerTarball(version: string): string {
  return `${NPM_REGISTRY}/typescript/-/typescript-${version}.tgz`;
}

/**
 * Download a TypeScript release and keep the compiler and its lib files.
 * Refuses anything but the registry's own tarball with a sha512 to check.
 */
export async function fetchCompiler(release: CompilerRelease): Promise<PackageFiles> {
  if (semver.valid(release.version) !== release.version || release.resolved !== compilerTarball(release.version)) {
    throw new Error(`refusing to load TypeScript from ${release.resolved}`);
  }
  if (!/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(release.integrity)) {
    throw new Error(`refusing to load TypeScript ${release.version} without a sha512 integrity`);
  }
  return await fetchPackage(release, selectCompilerFiles, { requireIntegrity: true });
}

function registryFor(name: string): string {
  return name.startsWith('@jsr/') ? 'https://npm.jsr.io' : 'https://registry.npmjs.org';
}

interface Packument {
  'dist-tags'?: Record<string, string>;
  versions?: Record<string, { dist?: { tarball?: string; integrity?: string } }>;
}

export interface ResolvedPackage extends PackageSource {
  name: string;
  version: string;
}

/**
 * Pick a version for `name` from the registry, the way `npm install` would for a
 * package.json range. Handles `npm:` aliases and dist-tags. Returns undefined for
 * specifiers that point outside a registry (git, file, workspace, ...).
 */
export function resolveFromRegistry(name: string, spec: string): Promise<ResolvedPackage | undefined> {
  const key = `${name}@${spec}`;
  let resolved = resolutions.get(key);
  if (!resolved) {
    resolved = resolve(name, spec);
    resolutions.set(key, resolved);
    resolved.catch(() => resolutions.delete(key));
  }
  return resolved;
}

const resolutions = new Map<string, Promise<ResolvedPackage | undefined>>();

async function resolve(name: string, spec: string): Promise<ResolvedPackage | undefined> {
  const alias = spec.match(/^npm:((?:@[^/@]+\/)?[^@]+)(?:@(.*))?$/);
  if (alias) {
    name = alias[1];
    spec = alias[2] || 'latest';
  }

  const isRange = semver.validRange(spec) !== null;
  if (!isRange && !/^[a-z][\w.-]*$/i.test(spec)) return undefined;

  const response = await fetch(`${registryFor(name)}/${name.replace('/', '%2f')}`, {
    headers: { Accept: 'application/vnd.npm.install-v1+json' },
  });
  if (!response.ok) return undefined;
  const packument: Packument = await response.json();
  const versions = Object.keys(packument.versions ?? {});

  const latest = packument['dist-tags']?.latest;
  const version = isRange
    ? (latest && semver.satisfies(latest, spec) ? latest : semver.maxSatisfying(versions, spec))
    : packument['dist-tags']?.[spec];
  const dist = version ? packument.versions?.[version]?.dist : undefined;
  if (!version || !dist?.tarball) return undefined;

  return { name, version, resolved: dist.tarball, integrity: dist.integrity };
}

/** In-memory cache in front of an optional persistent one. */
export class LayeredPackageCache implements PackageCache {
  private memory = new Map<string, PackageFiles>();

  constructor(private persistent?: PackageCache) {}

  async get(key: string): Promise<PackageFiles | undefined> {
    const hit = this.memory.get(key);
    if (hit) return hit;
    const stored = await this.persistent?.get(key).catch(() => undefined);
    if (stored) this.memory.set(key, stored);
    return stored;
  }

  async put(key: string, value: PackageFiles): Promise<void> {
    this.memory.set(key, value);
    await this.persistent?.put(key, value).catch(() => undefined);
  }
}

/** Package cache persisted in IndexedDB, so each tarball is downloaded once per browser. */
export class IndexedDBPackageCache implements PackageCache {
  private db: Promise<IDBDatabase>;

  /**
   * Version 2 dropped `shakespeare-tsc`, whose compilers were keyed by a URL
   * from the project's lockfile.
   */
  constructor(name = 'shakespeare-tsc-2') {
    if (name === 'shakespeare-tsc-2') {
      try {
        indexedDB.deleteDatabase('shakespeare-tsc');
      } catch {
        // Nothing to drop.
      }
    }
    this.db = new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('packages');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  private async request<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const request = fn(db.transaction('packages', mode).objectStore('packages'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  get(key: string): Promise<PackageFiles | undefined> {
    return this.request('readonly', (store) => store.get(key));
  }

  async put(key: string, value: PackageFiles): Promise<void> {
    await this.request('readwrite', (store) => store.put(value, key));
  }
}
