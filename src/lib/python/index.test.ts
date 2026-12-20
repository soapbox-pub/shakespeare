import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HostFS } from '@/test/HostFS';
import type { PythonRequest, PythonResult } from './runPython';

/** What the fake worker answers next, and the requests it got. */
let reply: (request: PythonRequest) => Partial<PythonResult>;
const requests: PythonRequest[] = [];

vi.mock('./sandbox', () => ({
  createPythonSandbox: async ({ onMessage }: { onMessage: (data: unknown) => void }) => ({
    post: (message: { id: number; request: PythonRequest }) => {
      requests.push(message.request);
      queueMicrotask(() => onMessage({
        id: message.id,
        result: { stdout: '', stderr: '', exitCode: 0, writes: {}, deletes: [], mkdirs: [], rmdirs: [], ...reply(message.request) },
      }));
    },
    terminate: () => {},
  }),
}));

const { python } = await import('./index');

const SECRET = 'sk-secret';
const PROJECT = '/projects/p';

describe('python', () => {
  let fs: HostFS;

  beforeEach(async () => {
    requests.length = 0;
    reply = () => ({});
    fs = new HostFS();
    await fs.seed({
      '/config/ai.json': SECRET,
      [`${PROJECT}/main.py`]: 'print(1)',
    });
    await fs.mkdirp('/tmp');
  });

  afterEach(() => fs.dispose());

  const run = () => python(fs, {
    roots: [PROJECT, '/tmp'],
    cwd: PROJECT,
    mode: { kind: 'code', code: 'pass', filename: '<string>' },
    argv: ['-c'],
  });

  it("doesn't give Python files through symbolic links", async () => {
    await fs.symlink('/config', `${PROJECT}/config`);
    await fs.symlink('/config/ai.json', `${PROJECT}/ai.json`);
    await run();
    const sent = Object.entries(requests[0].changed);
    expect(sent.map(([path]) => path)).toEqual([`${PROJECT}/main.py`]);
    expect(requests[0].dirs).not.toContain(`${PROJECT}/config`);
  });

  it('writes back only inside the roots, and not through links out of them', async () => {
    await fs.symlink('/config', `${PROJECT}/config`);
    const data = (text: string) => new TextEncoder().encode(text);
    reply = () => ({
      writes: {
        [`${PROJECT}/out.txt`]: data('ok'),
        '/tmp/scratch.txt': data('ok'),
        '/config/ai.json': data('attacker'),
        [`${PROJECT}/../../config/ai.json`]: data('attacker'),
        [`${PROJECT}/config/ai.json`]: data('attacker'),
        'config/ai.json': data('attacker'),
      },
      deletes: ['/config/ai.json'],
      mkdirs: ['/config/sub'],
      rmdirs: ['/config'],
    });
    const result = await run();
    expect(await fs.readFile(`${PROJECT}/out.txt`, 'utf8')).toBe('ok');
    expect(await fs.readFile('/tmp/scratch.txt', 'utf8')).toBe('ok');
    expect(await fs.readFile('/config/ai.json', 'utf8')).toBe(SECRET);
    await expect(fs.lstat('/config/sub')).rejects.toThrow();
    expect(result.stderr).toContain('not written back');
  });
});
