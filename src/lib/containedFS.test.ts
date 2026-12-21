import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NPool } from '@nostrify/nostrify';

import { HostFS } from '@/test/HostFS';
import { ContainedFS, WriteEscapeError } from './containedFS';
import { Git } from './git';
import { createWorkerTools } from './tools/workerTools';
import type { Tool } from './tools/Tool';

const PROJECT = '/projects/p';
const OTHER = '/projects/victim';
const VICTIM_PACKAGE = '{"name":"victim","dependencies":{"left-pad":"1.0.0"}}';

describe('ContainedFS', () => {
  let host: HostFS;
  let fs: ContainedFS;

  beforeEach(async () => {
    host = new HostFS();
    await host.seed({
      [`${PROJECT}/src/a.ts`]: 'a',
      [`${OTHER}/src/main.ts`]: 'victim',
      '/tmp/t.txt': 't',
      '/elsewhere/secret.txt': 'secret',
    });
    fs = new ContainedFS(host, { projectRoot: PROJECT });
  });

  afterEach(() => host.dispose());

  it('writes inside the project, /tmp and another project named by its own path', async () => {
    await fs.writeFile(`${PROJECT}/src/b.ts`, 'b');
    await fs.mkdir(`${PROJECT}/x/y`, { recursive: true });
    await fs.writeFile('/tmp/u.txt', 'u');
    await fs.writeFile(`${OTHER}/src/new.ts`, 'n');
    expect(await host.readFile(`${PROJECT}/src/b.ts`, 'utf8')).toBe('b');
    expect((await host.stat(`${PROJECT}/x/y`)).isDirectory()).toBe(true);
    expect(await host.readFile('/tmp/u.txt', 'utf8')).toBe('u');
    expect(await host.readFile(`${OTHER}/src/new.ts`, 'utf8')).toBe('n');
  });

  it('follows links that stay inside, writing to their target', async () => {
    await host.symlink('a.ts', `${PROJECT}/src/link.ts`);
    await host.symlink(`${PROJECT}/src`, `${PROJECT}/lib`);
    await fs.writeFile(`${PROJECT}/src/link.ts`, 'through');
    await fs.writeFile(`${PROJECT}/lib/c.ts`, 'c');
    expect(await host.readFile(`${PROJECT}/src/a.ts`, 'utf8')).toBe('through');
    expect(await host.readFile(`${PROJECT}/src/c.ts`, 'utf8')).toBe('c');
  });

  it("doesn't write, make, delete or rename through a link that leads out", async () => {
    await host.symlink(`${OTHER}/src/main.ts`, `${PROJECT}/src/x.ts`);
    await host.symlink(`${OTHER}/src`, `${PROJECT}/shared`);
    await host.symlink('../../victim/src', `${PROJECT}/src/rel`);
    await host.symlink('/elsewhere', '/tmp/out');

    const attempts = [
      () => fs.writeFile(`${PROJECT}/src/x.ts`, 'pwned'),
      () => fs.writeFile(`${PROJECT}/shared/main.ts`, 'pwned'),
      () => fs.writeFile(`${PROJECT}/src/rel/main.ts`, 'pwned'),
      () => fs.writeFile(`${PROJECT}/shared/new.ts`, 'pwned'),
      () => fs.mkdir(`${PROJECT}/shared/dir`),
      () => fs.mkdir(`${PROJECT}/shared/a/b`, { recursive: true }),
      () => fs.unlink(`${PROJECT}/shared/main.ts`),
      () => fs.rmdir(`${PROJECT}/shared/../shared/x`),
      () => fs.rename(`${PROJECT}/shared/main.ts`, `${PROJECT}/stolen.ts`),
      () => fs.rename(`${PROJECT}/src/a.ts`, `${PROJECT}/shared/main.ts`),
      () => fs.symlink('/x', `${PROJECT}/shared/l`),
      () => fs.writeFile('/tmp/out/secret.txt', 'pwned'),
      () => fs.writeFile('/elsewhere/secret.txt', 'pwned'),
      () => fs.writeFile(`${PROJECT}/../../elsewhere/secret.txt`, 'pwned'),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toBeInstanceOf(WriteEscapeError);
    }
    expect(await host.readFile(`${OTHER}/src/main.ts`, 'utf8')).toBe('victim');
    expect(await host.readdir(`${OTHER}/src`)).toEqual(['main.ts']);
    expect(await host.readFile('/elsewhere/secret.txt', 'utf8')).toBe('secret');
  });

  it('deletes and renames a link itself, not what it points to', async () => {
    await host.symlink(`${OTHER}/src/main.ts`, `${PROJECT}/src/x.ts`);
    await host.symlink(`${OTHER}/src`, `${PROJECT}/shared`);
    await fs.rename(`${PROJECT}/src/x.ts`, `${PROJECT}/src/y.ts`);
    await fs.unlink(`${PROJECT}/src/y.ts`);
    await fs.unlink(`${PROJECT}/shared`);
    expect(await host.readdir(`${PROJECT}/src`)).toEqual(['a.ts']);
    expect(await host.readFile(`${OTHER}/src/main.ts`, 'utf8')).toBe('victim');
  });

  it('reads anywhere, as before', async () => {
    await host.symlink(`${OTHER}/src/main.ts`, `${PROJECT}/src/x.ts`);
    expect(await fs.readFile(`${PROJECT}/src/x.ts`, 'utf8')).toBe('victim');
    expect(await fs.readFile('/elsewhere/secret.txt', 'utf8')).toBe('secret');
  });
});

describe("the assistant's tools", () => {
  let host: HostFS;
  let tools: Record<string, Tool<unknown>>;

  const call = (name: string, args: unknown) => tools[name].execute(args);
  const shell = async (command: string) => (await call('shell', { command })).content as string;

  beforeEach(async () => {
    host = new HostFS();
    await host.seed({
      [`${PROJECT}/package.json`]: '{"name":"p"}',
      [`${PROJECT}/src/a.ts`]: 'a',
      [`${OTHER}/src/main.ts`]: 'victim',
      [`${OTHER}/package.json`]: VICTIM_PACKAGE,
    });
    await host.mkdirp('/tmp');
    // A cloned project's links into another project.
    await host.symlink(`${OTHER}/src/main.ts`, `${PROJECT}/src/x.ts`);
    await host.symlink(`${OTHER}/src`, `${PROJECT}/shared`);

    const nostr = { req: vi.fn(), query: vi.fn(), event: vi.fn(), relays: new Map() } as unknown as NPool;
    tools = createWorkerTools({
      fs: host,
      git: new Git({ fs: host, nostr }),
      projectId: 'p',
      cwd: PROJECT,
      projectsPath: '/projects',
      tmpPath: '/tmp',
      corsProxy: 'https://proxy.shakespeare.diy/?url={href}',
      esmUrl: 'https://esm.sh',
      writeRelays: [],
      skills: [],
    });
  });

  afterEach(() => host.dispose());

  const victimUntouched = async () => {
    expect(await host.readFile(`${OTHER}/src/main.ts`, 'utf8')).toBe('victim');
    expect((await host.readdir(`${OTHER}/src`)).sort()).toEqual(['main.ts']);
  };

  it('write and edit refuse a file that links out of the project', async () => {
    await expect(call('write', { filePath: 'src/x.ts', content: 'pwned' })).rejects.toThrow(/symbolic link|EACCES/);
    await expect(call('write', { filePath: 'shared/new.ts', content: 'pwned' })).rejects.toThrow(/symbolic link|EACCES/);
    await expect(call('edit', { filePath: 'src/x.ts', oldString: 'victim', newString: 'pwned' })).rejects.toThrow(/symbolic link|EACCES/);
    await victimUntouched();

    // Ordinary writes still work.
    await call('write', { filePath: 'src/b.ts', content: 'b' });
    await call('edit', { filePath: 'src/a.ts', oldString: 'a', newString: 'A' });
    expect(await host.readFile(`${PROJECT}/src/b.ts`, 'utf8')).toBe('b');
    expect(await host.readFile(`${PROJECT}/src/a.ts`, 'utf8')).toBe('A');
  });

  it('the shell refuses writes, deletes, moves and copies through such links', async () => {
    for (const command of [
      'echo pwned > src/x.ts',
      'echo pwned >> src/x.ts',
      'echo pwned | tee shared/main.ts',
      'sed -i s/victim/pwned/ src/x.ts',
      'touch shared/new.ts',
      'mkdir shared/dir',
      'cp src/a.ts shared/copied.ts',
      'mv src/a.ts shared/main.ts',
      'rm shared/main.ts',
      'rm -rf shared/',
    ]) {
      await shell(command);
    }
    await victimUntouched();
    expect(await shell('echo pwned > src/x.ts; echo $?')).toMatch(/symbolic link/);

    // Removing the link removes the link.
    await shell('rm src/x.ts; rm -r shared');
    await victimUntouched();
    await expect(host.lstat(`${PROJECT}/src/x.ts`)).rejects.toThrow();
    await expect(host.lstat(`${PROJECT}/shared`)).rejects.toThrow();
  });

  it('npm tools refuse a package.json that links out of the project', async () => {
    await host.unlink(`${PROJECT}/package.json`);
    await host.symlink(`${OTHER}/package.json`, `${PROJECT}/package.json`);
    await expect(call('npm_remove_package', { name: 'left-pad' })).rejects.toThrow(/symbolic link|EACCES/);
    expect(await host.readFile(`${OTHER}/package.json`, 'utf8')).toBe(VICTIM_PACKAGE);
  });
});
