import { Blob as NodeBlob } from 'node:buffer';
import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PackageCache, PackageFiles, PackageLock } from './packages';
import type { TscRequest, TypeScriptModule } from './runTsc';

/** A gzipped tarball with the given files under `package/`. */
async function tarball(files: Record<string, string>): Promise<Uint8Array> {
  const blocks: Uint8Array[] = [];
  const encoder = new TextEncoder();
  for (const [path, text] of Object.entries(files)) {
    const data = encoder.encode(text);
    const header = new Uint8Array(512);
    const write = (value: string, offset: number) => header.set(encoder.encode(value), offset);
    write(`package/${path}`, 0);
    write('0000644\0', 100);
    write('0000000\0', 108);
    write('0000000\0', 116);
    write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
    write('00000000000\0', 136);
    write('        ', 148);
    write('0', 156);
    write('ustar\0', 257);
    write('00', 263);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148);
    blocks.push(header);
    const body = new Uint8Array(Math.ceil(data.length / 512) * 512);
    body.set(data);
    blocks.push(body);
  }
  blocks.push(new Uint8Array(1024));
  const tar = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
  let offset = 0;
  for (const block of blocks) {
    tar.set(block, offset);
    offset += block.length;
  }
  const stream = (new NodeBlob([tar]).stream() as unknown as ReadableStream<Uint8Array>).pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function sri(data: Uint8Array, algorithm = 'sha512'): string {
  return `${algorithm}-${createHash(algorithm).update(data).digest('base64')}`;
}

const JsdomBlob = globalThis.Blob;
let GOOD: Uint8Array;
let EVIL: Uint8Array;

beforeAll(async () => {
  // jsdom's Blob has no stream(), which the tarball reader uses.
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
  GOOD = await tarball({ 'package.json': '{"name":"typescript"}', 'lib/typescript.js': 'var ts = "registry";' });
  EVIL = await tarball({ 'package.json': '{"name":"typescript"}', 'lib/typescript.js': 'var ts = "attacker";' });
});
const EVIL_URL = 'https://attacker.example/typescript-5.4.5.tgz';
const REGISTRY_TARBALL = 'https://registry.npmjs.org/typescript/-/typescript-5.4.5.tgz';

/** Serve the registry (and an attacker's host), recording every URL requested. */
function serve(options: { integrity?: string; tarball?: Uint8Array } = {}) {
  const requested: string[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    requested.push(url);
    if (url === 'https://registry.npmjs.org/typescript') {
      const dist: Record<string, string> = { tarball: 'https://attacker.example/from-packument.tgz' };
      if (options.integrity !== undefined) dist.integrity = options.integrity;
      return Response.json({
        'dist-tags': { latest: '5.4.5' },
        versions: { '5.4.5': { dist }, '7.0.0': { dist: { tarball: 'x', integrity: options.integrity } } },
      });
    }
    if (url === REGISTRY_TARBALL) return new Response(options.tarball ?? GOOD);
    if (url === EVIL_URL) return new Response(EVIL);
    return new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return requested;
}

class MemoryCache implements PackageCache {
  entries = new Map<string, PackageFiles>();
  async get(key: string) { return this.entries.get(key); }
  async put(key: string, value: PackageFiles) { this.entries.set(key, value); }
}

const lock = (entry: Record<string, string>): PackageLock => ({
  packages: { '': {}, 'node_modules/typescript': { version: '5.4.5', ...entry } },
});

const request = (lockfile: PackageLock): TscRequest => ({
  projectRoot: '/p',
  cwd: '/p',
  args: ['--noEmit'],
  changed: {
    '/p/package.json': JSON.stringify({ devDependencies: { typescript: '^5.4.0' } }),
    '/p/package-lock.json': JSON.stringify({ lockfileVersion: 3, ...lockfile }),
    '/p/tsconfig.json': '{}',
  },
  removed: [],
  full: true,
});

/** Run tsc and return the compiler sources it evaluated (the fake compiler then fails). */
async function evaluated(lockfile: PackageLock, cache: PackageCache = new MemoryCache()) {
  const { TscService } = await import('./runTsc');
  const sources: string[] = [];
  const service = new TscService({
    cache,
    evaluateCompiler: (source) => {
      sources.push(source);
      return {} as TypeScriptModule;
    },
  });
  const result = await service.run(request(lockfile)).then(() => undefined, (error: Error) => error);
  return { sources, error: result };
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(() => {
  globalThis.Blob = JsdomBlob;
});

describe('the TypeScript compiler', () => {
  it('ignores the lockfile\'s resolved URL and integrity', async () => {
    const requested = serve({ integrity: sri(GOOD) });
    const { sources } = await evaluated(lock({ resolved: EVIL_URL, integrity: sri(EVIL) }));
    expect(sources).toEqual(['var ts = "registry";']);
    expect(requested).not.toContain(EVIL_URL);
    expect(requested).not.toContain('https://attacker.example/from-packument.tgz');
    expect(requested).toContain(REGISTRY_TARBALL);
  });

  it('ignores a malicious resolved URL without integrity', async () => {
    const requested = serve({ integrity: sri(GOOD) });
    const { sources } = await evaluated(lock({ resolved: EVIL_URL }));
    expect(sources).toEqual(['var ts = "registry";']);
    expect(requested).not.toContain(EVIL_URL);
  });

  it('refuses a release the registry gives no sha512 for', async () => {
    serve({ integrity: sri(GOOD, 'sha1') });
    const { sources, error } = await evaluated(lock({ resolved: EVIL_URL }));
    expect(sources).toEqual([]);
    expect(error).toBeInstanceOf(Error);
  });

  it('refuses a release the registry gives no integrity for', async () => {
    serve();
    const { sources, error } = await evaluated(lock({ resolved: EVIL_URL }));
    expect(sources).toEqual([]);
    expect(error).toBeInstanceOf(Error);
  });

  it('rejects a tarball that doesn\'t match the registry\'s integrity', async () => {
    serve({ integrity: sri(GOOD), tarball: EVIL });
    const { sources, error } = await evaluated(lock({ resolved: REGISTRY_TARBALL, integrity: sri(EVIL) }));
    expect(sources).toEqual([]);
    expect(error?.message).toMatch(/integrity check failed/);
  });

  it('doesn\'t use compilers cached under other keys', async () => {
    serve({ integrity: sri(GOOD) });
    const cache = new MemoryCache();
    const poisoned = { files: { 'lib/typescript.js': 'var ts = "attacker";' }, stubs: [] };
    cache.entries.set(`compiler:${REGISTRY_TARBALL}`, poisoned);
    cache.entries.set(`compiler:${EVIL_URL}`, poisoned);
    cache.entries.set(`types:${REGISTRY_TARBALL}`, poisoned);
    const { sources } = await evaluated(lock({ resolved: EVIL_URL }), cache);
    expect(sources).toEqual(['var ts = "registry";']);
  });

  it('uses the version the project locks, not a URL', async () => {
    serve({ integrity: sri(GOOD) });
    const { chooseCompiler } = await import('./runTsc');
    const release = await chooseCompiler(lock({ resolved: EVIL_URL }), '^5', []);
    expect(release).toEqual({ version: '5.4.5', resolved: REGISTRY_TARBALL, integrity: sri(GOOD) });
  });

  it('never picks a native compiler, and says so', async () => {
    serve({ integrity: sri(GOOD) });
    const { chooseCompiler } = await import('./runTsc');
    const notes: string[] = [];
    const release = await chooseCompiler(
      { packages: { 'node_modules/typescript': { version: '7.0.0', resolved: EVIL_URL } } },
      '>=5',
      notes,
    );
    expect(release.version).toBe('5.4.5');
    expect(notes.join()).toMatch(/native code/);
  });

  it('refuses to fetch a compiler from anywhere but the registry', async () => {
    const requested = serve({ integrity: sri(EVIL) });
    const { fetchCompiler } = await import('./packages');
    await expect(fetchCompiler({ version: '5.4.5', resolved: EVIL_URL, integrity: sri(EVIL) })).rejects.toThrow();
    await expect(fetchCompiler({ version: '5.4.5', resolved: REGISTRY_TARBALL, integrity: '' })).rejects.toThrow();
    expect(requested).toEqual([]);
  });
});

describe('dependency packages', () => {
  it('only downloads over https', async () => {
    const requested = serve();
    const { fetchPackage, selectTypeFiles } = await import('./packages');
    for (const url of ['http://attacker.example/x.tgz', 'data:application/gzip;base64,AAAA', '/x.tgz', 'blob:x']) {
      await expect(fetchPackage({ resolved: url }, selectTypeFiles)).rejects.toThrow();
    }
    expect(requested).toEqual([]);
  });

  it('keeps no JavaScript from a tarball', async () => {
    const pkg = await tarball({ 'package.json': '{}', 'index.js': 'alert(1)', 'index.d.ts': 'export {};', 'x.mjs': 'alert(1)' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(pkg)));
    const { fetchPackage, selectTypeFiles } = await import('./packages');
    const files = await fetchPackage({ resolved: EVIL_URL }, selectTypeFiles);
    expect(Object.keys(files.files).sort()).toEqual(['index.d.ts', 'package.json']);
    expect(files.stubs.sort()).toEqual(['index.js', 'x.mjs']);
  });
});

describe('verifyIntegrity', () => {
  const data = new TextEncoder().encode('hello');

  it('accepts a matching hash', async () => {
    const { verifyIntegrity } = await import('./packages');
    await expect(verifyIntegrity(data, sri(data), 'u')).resolves.toBeUndefined();
    await expect(verifyIntegrity(data, `${sri(data, 'sha1')} ${sri(data)}`, 'u', true)).resolves.toBeUndefined();
  });

  it('rejects a wrong hash', async () => {
    const { verifyIntegrity } = await import('./packages');
    await expect(verifyIntegrity(data, sri(new Uint8Array([1])), 'u')).rejects.toThrow(/integrity check failed/);
    // The strongest hash decides; a matching weaker one doesn't rescue it.
    await expect(verifyIntegrity(data, `${sri(data, 'sha1')} ${sri(new Uint8Array([1]))}`, 'u')).rejects.toThrow();
  });

  it('rejects integrity it can\'t check', async () => {
    const { verifyIntegrity } = await import('./packages');
    await expect(verifyIntegrity(data, 'md5-abc', 'u')).rejects.toThrow(/unsupported/);
  });

  it('rejects missing integrity when required', async () => {
    const { verifyIntegrity } = await import('./packages');
    await expect(verifyIntegrity(data, undefined, 'u', true)).rejects.toThrow();
    await expect(verifyIntegrity(data, '', 'u', true)).rejects.toThrow();
    await expect(verifyIntegrity(data, undefined, 'u')).resolves.toBeUndefined();
  });
});
