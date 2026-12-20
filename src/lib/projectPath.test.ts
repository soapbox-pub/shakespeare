import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HostFS } from '@/test/HostFS';
import { PathEscapeError, isInside, readFileInside, realpathInside, removeTree } from './projectPath';

describe('projectPath', () => {
  let fs: HostFS;

  beforeEach(async () => {
    fs = new HostFS();
    await fs.seed({
      '/config/ai.json': 'secret',
      '/projects/p/dist/index.html': 'page',
      '/projects/p/src/a.ts': 'a',
    });
  });

  afterEach(() => fs.dispose());

  it('isInside', () => {
    expect(isInside('/projects/p/src', '/projects/p')).toBe(true);
    expect(isInside('/projects/p', '/projects/p/')).toBe(true);
    expect(isInside('/projects/p2/x', '/projects/p')).toBe(false);
    expect(isInside('/projects/p/../../config', '/projects/p')).toBe(false);
  });

  it('resolves links that stay inside', async () => {
    await fs.symlink('../src', '/projects/p/dist/src');
    await fs.symlink('/projects/p/src/a.ts', '/projects/p/dist/a.ts');
    expect(await realpathInside(fs, '/projects/p', '/projects/p/dist/src/a.ts')).toBe('/projects/p/src/a.ts');
    expect(await readFileInside(fs, '/projects/p', '/projects/p/dist/a.ts', 'utf8')).toBe('a');
  });

  it('refuses ../ and links out of the root', async () => {
    await fs.symlink('/config', '/projects/p/dist/config');
    await fs.symlink('../../../config/ai.json', '/projects/p/dist/ai.json');
    await fs.symlink('../src/a.ts', '/projects/p/dist/a.ts');
    const dist = '/projects/p/dist';
    for (const path of ['/../../../config/ai.json', '/config/ai.json', '/ai.json', '/a.ts']) {
      await expect(readFileInside(fs, dist, dist + path)).rejects.toThrow();
    }
    await expect(realpathInside(fs, dist, dist + '/config/ai.json')).rejects.toBeInstanceOf(PathEscapeError);
    expect(await readFileInside(fs, dist, dist + '/index.html', 'utf8')).toBe('page');
  });

  it('refuses link loops', async () => {
    await fs.symlink('b', '/projects/p/a');
    await fs.symlink('a', '/projects/p/b');
    await expect(realpathInside(fs, '/projects/p', '/projects/p/a')).rejects.toThrow(/symbolic links/);
  });

  it('removeTree removes links, not what they point at', async () => {
    await fs.symlink('/config', '/projects/p/dist/config');
    await removeTree(fs, '/projects/p/dist');
    expect(await fs.readFile('/config/ai.json', 'utf8')).toBe('secret');
    await expect(fs.lstat('/projects/p/dist')).rejects.toThrow();
  });
});
