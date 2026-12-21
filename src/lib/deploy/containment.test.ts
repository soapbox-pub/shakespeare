import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NPool } from '@nostrify/nostrify';

import { HostFS } from '@/test/HostFS';
import { Git } from '@/lib/git';
import { ProjectsManager } from '@/lib/ProjectsManager';
import { copyTreeInside, listFilesInside } from '@/lib/projectPath';
import { RailwayAdapter } from './RailwayAdapter';
import { VercelAdapter } from './VercelAdapter';

/**
 * Deploys upload, and duplicating copies, what's under a project. Projects are
 * untrusted, so a link in one must not bring in files from elsewhere in the
 * VFS: links inside are followed, links out of it are skipped.
 */

const PROJECT = '/projects/p';
const SECRET = 'other-project-secret';

async function seed(fs: HostFS): Promise<void> {
  await fs.seed({
    [`${PROJECT}/package.json`]: '{"name":"p"}',
    [`${PROJECT}/src/main.ts`]: 'main',
    [`${PROJECT}/assets/logo.svg`]: '<svg/>',
    [`${PROJECT}/dist/index.html`]: '<html></html>',
    [`${PROJECT}/dist/app.js`]: 'app',
    '/projects/other/.env': SECRET,
    '/projects/other/src/key.ts': SECRET,
  });
  // Links out of the project, to a file, a directory, and relatively
  await fs.symlink('/projects/other/.env', `${PROJECT}/dist/env.txt`);
  await fs.symlink('/projects/other/src', `${PROJECT}/dist/stolen`);
  await fs.symlink('../../other/src/key.ts', `${PROJECT}/src/key.ts`);
  // Links that stay inside
  await fs.symlink('../assets', `${PROJECT}/dist/assets`);
  await fs.symlink(`${PROJECT}/dist/app.js`, `${PROJECT}/dist/app2.js`);
  // A loop
  await fs.symlink('..', `${PROJECT}/dist/loop`);
}

describe('listFilesInside', () => {
  let fs: HostFS;

  beforeEach(async () => {
    fs = new HostFS();
    await seed(fs);
  });

  afterEach(() => fs.dispose());

  it('follows links inside, skips links out, and stops at loops', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const files = await listFilesInside(fs, PROJECT, `${PROJECT}/dist`);
    warn.mockRestore();
    // loop/ is the project itself, which is inside it; its dist/ is where this started, so it stops there.
    expect(files.map((f) => f.path)).toEqual([
      'app.js', 'app2.js', 'assets/logo.svg', 'index.html',
      'loop/assets/logo.svg', 'loop/package.json', 'loop/src/main.ts',
    ]);
    expect(files.find((f) => f.path === 'app2.js')?.real).toBe(`${PROJECT}/dist/app.js`);
    expect(files.find((f) => f.path === 'assets/logo.svg')?.real).toBe(`${PROJECT}/assets/logo.svg`);
  });

  it('skips entries by name', async () => {
    const files = await listFilesInside(fs, PROJECT, PROJECT, { skip: (name) => name === 'dist' || name === 'src' });
    expect(files.map((f) => f.path)).toEqual(['assets/logo.svg', 'package.json']);
  });

  it('refuses a directory that itself leads out', async () => {
    await fs.symlink('/projects/other', `${PROJECT}/out`);
    await expect(listFilesInside(fs, PROJECT, `${PROJECT}/out`)).rejects.toThrow(/outside/);
  });
});

describe('deploy adapters', () => {
  let fs: HostFS;
  let bodies: unknown[];

  beforeEach(async () => {
    fs = new HostFS();
    await seed(fs);
    bodies = [];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.dispose();
  });

  it('Vercel uploads only files inside the project', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: 'd', url: 'p.vercel.app', name: 'p', readyState: 'READY' }));
    });

    await new VercelAdapter({ fs, apiKey: 'k' }).deploy({ projectId: 'p', projectPath: PROJECT });

    const { files } = bodies[0] as { files: Array<{ file: string; data: string }> };
    expect(files.map((f) => f.file).sort()).toEqual([
      'app.js', 'app2.js', 'assets/logo.svg', 'index.html',
      'loop/assets/logo.svg', 'loop/package.json', 'loop/src/main.ts',
    ]);
    for (const f of files) expect(atob(f.data)).not.toContain(SECRET);
  });

  it('Railway packs only files inside the project', async () => {
    const adapter = new RailwayAdapter({ fs, apiKey: 'k' } as ConstructorParameters<typeof RailwayAdapter>[0]);
    const files = new Map<string, Uint8Array>();
    await (adapter as unknown as { collectFilesForTarball(p: string, f: Map<string, Uint8Array>): Promise<void> })
      .collectFilesForTarball(PROJECT, files);
    expect([...files.keys()].sort()).toEqual(['assets/logo.svg', 'package.json', 'src/main.ts']);
    for (const bytes of files.values()) expect(new TextDecoder().decode(bytes)).not.toContain(SECRET);
  });
});

describe('copyTreeInside', () => {
  it('copies a directory even after a link to it was copied', async () => {
    const fs = new HostFS();
    try {
      await fs.seed({ '/projects/p/b/f.txt': 'f' });
      await fs.symlink('b', '/projects/p/a');
      await copyTreeInside(fs, '/projects/p', '/projects/p', '/projects/q');
      expect(await fs.readFile('/projects/q/a/f.txt', 'utf8')).toBe('f');
      expect(await fs.readFile('/projects/q/b/f.txt', 'utf8')).toBe('f');
    } finally {
      fs.dispose();
    }
  });
});

describe('ProjectsManager.duplicateProject', () => {
  let fs: HostFS;

  beforeEach(async () => {
    fs = new HostFS();
    await seed(fs);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.dispose();
  });

  it("copies links inside as their contents and leaves out links out of the project", async () => {
    const nostr = { req: vi.fn(), query: vi.fn(), event: vi.fn(), relays: new Map() } as unknown as NPool;
    const manager = new ProjectsManager({ fs, git: new Git({ fs, nostr }), projectsPath: '/projects', templatesPath: '/templates' });

    const copy = await manager.duplicateProject('p', 'copy');

    const files = await listFilesInside(fs, copy.path, copy.path);
    expect(files.map((f) => f.path)).toEqual([
      'assets/logo.svg',
      'dist/app.js',
      'dist/app2.js',
      'dist/assets/logo.svg',
      'dist/index.html',
      'package.json',
      'src/main.ts',
    ]);
    for (const f of files) {
      expect(f.real.startsWith(copy.path + '/')).toBe(true);
      expect(await fs.readFile(f.real, 'utf8')).not.toContain(SECRET);
    }
    // Copied, not linked
    expect((await fs.lstat(`${copy.path}/dist/app2.js`)).isFile()).toBe(true);
  });
});
