import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HostFS } from '@/test/HostFS';

// The real esbuild (Node's build of esbuild-wasm), so resolution and loading
// go through the fs plugin exactly as they do in the browser.
vi.mock('@/lib/esbuild', () => ({
  getEsbuild: async () => (await import('esbuild-wasm')).default ?? await import('esbuild-wasm'),
}));

// esbuild checks that TextEncoder's arrays are this realm's Uint8Array, which
// jsdom's environment breaks.
const RealmTextEncoder = globalThis.TextEncoder;
globalThis.TextEncoder = class extends RealmTextEncoder {
  encode(input?: string) {
    return new Uint8Array(super.encode(input));
  }
} as typeof TextEncoder;

const { parseHTML } = await import('linkedom');
const { buildProject } = await import('./index');

const SECRET = 'sk-secret-provider-key';
const PROJECT = '/projects/evil';

function domParser(): DOMParser {
  return {
    parseFromString: (html: string) => parseHTML(html).document,
  } as unknown as DOMParser;
}

const INDEX_HTML = '<!doctype html><html><head></head><body><script type="module" src="/src/main.ts"></script></body></html>';

/** Every byte of the build's output, the project's dist directory included. */
async function distText(fs: HostFS, files: Record<string, Uint8Array>): Promise<string> {
  const out: string[] = Object.values(files).map((f) => new TextDecoder().decode(f));
  const walk = async (dir: string): Promise<void> => {
    for (const name of await fs.readdir(dir)) {
      const path = `${dir}/${name}`;
      const st = await fs.lstat(path);
      if (st.isDirectory()) await walk(path);
      else if (st.isFile()) out.push(await fs.readFile(path, 'utf8'));
      else out.push(`<symlink ${path} -> ${await fs.readlink(path)}>`);
    }
  };
  await walk(`${PROJECT}/dist`);
  return out.join('\n');
}

describe('the build stays inside the project', () => {
  let fs: HostFS;

  beforeEach(async () => {
    // Specifiers the fs plugin doesn't take go to the ESM CDN; keep it offline.
    vi.stubGlobal('fetch', async () => new Response('not found', { status: 404 }));
    fs = new HostFS();
    await fs.seed({
      '/config/ai.json': JSON.stringify({ providers: [{ apiKey: SECRET }] }),
      '/projects/other/src/secret.ts': `export default ${JSON.stringify(SECRET)};`,
      [`${PROJECT}/index.html`]: INDEX_HTML,
      [`${PROJECT}/package.json`]: '{}',
      [`${PROJECT}/src/real.ts`]: 'export default "fine";',
      [`${PROJECT}/public/robots.txt`]: 'User-agent: *',
    });
  });

  afterEach(() => {
    fs.dispose();
    vi.unstubAllGlobals();
  });

  async function build(main: string): Promise<{ text: string; error?: unknown }> {
    await fs.writeFile(`${PROJECT}/src/main.ts`, main);
    try {
      const { files } = await buildProject({ fs, projectPath: PROJECT, domParser: domParser(), esmUrl: 'https://esm.sh' });
      return { text: await distText(fs, files) };
    } catch (error) {
      return { text: '', error };
    }
  }

  it('builds a project that imports its own files', async () => {
    await fs.symlink('./real.ts', `${PROJECT}/src/alias.ts`);
    const { text, error } = await build(
      'import a from "./real"; import b from "/src/real.ts"; import c from "@/real"; import d from "./alias"; console.log(a, b, c, d);',
    );
    expect(error).toBeUndefined();
    expect(text).toContain('fine');
    expect(text).toContain('User-agent');
  }, 30_000);

  it('does not resolve absolute imports outside the project', async () => {
    const { text, error } = await build('import x from "/config/ai.json"; console.log(x);');
    expect(error).toBeDefined();
    expect(text).not.toContain(SECRET);
  }, 30_000);

  it('does not resolve ../ out of the project', async () => {
    for (const spec of ['../../../config/ai.json', '../../other/src/secret', '@/../../../config/ai.json']) {
      const { text, error } = await build(`import x from ${JSON.stringify(spec)}; console.log(x);`);
      expect(error, spec).toBeDefined();
      expect(text, spec).not.toContain(SECRET);
    }
  }, 30_000);

  it('does not follow a symbolic link in src/ out of the project', async () => {
    await fs.symlink('/config', `${PROJECT}/src/config`);
    await fs.symlink('../../../config/ai.json', `${PROJECT}/src/ai.json`);
    for (const spec of ['./config/ai.json', './ai.json', './ai.json?raw']) {
      const { text, error } = await build(`import x from ${JSON.stringify(spec)}; console.log(x);`);
      expect(error, spec).toBeDefined();
      expect(text, spec).not.toContain(SECRET);
    }
  }, 30_000);

  it('does not copy symbolic links in public/ that lead out of the project', async () => {
    await fs.symlink('/config', `${PROJECT}/public/config`);
    await fs.symlink('../../../config/ai.json', `${PROJECT}/public/ai.json`);
    await fs.symlink('.', `${PROJECT}/public/loop`);
    const { text, error } = await build('console.log("hi");');
    expect(error).toBeUndefined();
    expect(text).toContain('User-agent');
    expect(text).not.toContain(SECRET);
  }, 30_000);

  it('does not read index.html or package.json through a link out of the project', async () => {
    // Another project's page, say, with something private in it
    await fs.writeFile('/projects/other/index.html', INDEX_HTML.replace('<body>', `<body><!-- ${SECRET} -->`));
    await fs.unlink(`${PROJECT}/index.html`);
    await fs.symlink('/projects/other/index.html', `${PROJECT}/index.html`);
    const { text, error } = await build('console.log("hi");');
    expect(error).toBeDefined();
    expect(text).not.toContain(SECRET);

    // A package.json whose file: dependency points at another project
    await fs.unlink(`${PROJECT}/index.html`);
    await fs.writeFile(`${PROJECT}/index.html`, INDEX_HTML);
    await fs.writeFile(`${PROJECT}/package.json`, '{"dependencies":{"x":"file:../other/src"}}');
    const second = await build('import x from "x/secret"; console.log(x);');
    expect(second.text).not.toContain(SECRET);
  }, 30_000);

  it('replaces a dist/ that is a link instead of writing through it', async () => {
    await fs.symlink('/config', `${PROJECT}/dist`);
    await fs.writeFile(`${PROJECT}/public/ai.json`, '{"providers":[{"apiKey":"attacker"}]}');
    const { error } = await build('console.log("hi");');
    expect(error).toBeUndefined();
    expect(await fs.readFile('/config/ai.json', 'utf8')).toContain(SECRET);
    expect((await fs.lstat(`${PROJECT}/dist`)).isDirectory()).toBe(true);
  }, 30_000);
});
