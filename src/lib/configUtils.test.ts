import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_CONFIG_STORAGE_KEY,
  SETTINGS_STORAGE_KEYS,
  legacyConfigPath,
  migrateLegacySettings,
  readAISettings,
  readDeploySettings,
  readGitSettings,
  resetLegacySettingsMigration,
  writeAISettings,
  writeDeploySettings,
  writeGitSettings,
} from './configUtils';
import { HostFS } from '@/test/HostFS';
import type { AISettings } from '@/contexts/AISettingsContext';
import type { GitSettings } from '@/contexts/GitSettingsContext';
import type { DeploySettings } from '@/contexts/DeploySettingsContext';
import { DEFAULT_DEPLOY_PROVIDERS } from '@/lib/deployProviderPresets';

const sampleAISettings: AISettings = {
  providers: [
    {
      id: 'openai',
      name: 'OpenAI',
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'sk-test123',
    },
  ],
  recentlyUsedModels: ['openai/gpt-4', 'openai/gpt-3.5-turbo'],
  mcpServers: {},
};

const sampleGitSettingsNew: GitSettings = {
  credentials: [
    {
      id: '6c1f0a5e-1111-4222-8333-944455556666',
      name: 'GitHub',
      origin: 'https://github.com',
      username: 'user',
      password: 'token123',
    },
  ],
};

const sampleGitSettingsOld = {
  credentials: {
    'https://github.com': {
      username: 'user',
      password: 'token123',
    },
  },
};

const sampleDeploySettings: DeploySettings = {
  providers: [
    { id: 'provider-1', name: 'My Netlify', type: 'netlify', apiKey: 'netlify-token-123' },
    { id: 'provider-2', name: 'My Vercel', type: 'vercel', apiKey: 'vercel-token-456' },
    {
      id: 'provider-3',
      name: 'Shakespeare',
      type: 'npanel',
      dashboardHost: 'npanel.shakespeare.to',
      domain: 'shakespeare.wtf',
      relayUrls: ['wss://relay.ditto.pub'],
      blossomServers: ['https://blossom.ditto.pub'],
    },
    { id: 'provider-4', name: 'My Cloudflare', type: 'cloudflare', apiKey: 'cloudflare-token-789', accountId: 'account-123' },
  ],
};

describe('configUtils', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('AI settings', () => {
    it('reads what was written', () => {
      writeAISettings(sampleAISettings);
      expect(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEYS.ai)!)).toEqual(sampleAISettings);
      expect(readAISettings()).toEqual(sampleAISettings);
    });

    it('fills in provider names from presets', () => {
      localStorage.setItem(SETTINGS_STORAGE_KEYS.ai, JSON.stringify({
        providers: [{ id: 'openai', baseURL: 'https://api.openai.com/v1', apiKey: 'sk' }],
        recentlyUsedModels: [],
      }));
      expect(readAISettings().providers[0].name).toBe('OpenAI');
    });

    it('defaults when nothing is stored, or it is not JSON', () => {
      const defaults = { providers: [], recentlyUsedModels: [], mcpServers: {} };
      expect(readAISettings()).toEqual(defaults);
      localStorage.setItem(SETTINGS_STORAGE_KEYS.ai, 'invalid json');
      expect(readAISettings()).toEqual(defaults);
    });

    it("doesn't rewrite settings that are already stored", () => {
      writeAISettings(sampleAISettings);
      const setItem = vi.spyOn(localStorage, 'setItem');
      writeAISettings(sampleAISettings);
      expect(setItem).not.toHaveBeenCalled();
      setItem.mockRestore();
    });
  });

  describe('Git settings', () => {
    it('reads what was written', () => {
      writeGitSettings(sampleGitSettingsNew);
      expect(readGitSettings()).toEqual(sampleGitSettingsNew);
    });

    it('converts the old map of credentials', () => {
      localStorage.setItem(SETTINGS_STORAGE_KEYS.git, JSON.stringify(sampleGitSettingsOld));
      const result = readGitSettings();
      expect(result.credentials).toHaveLength(1);
      expect(result.credentials[0]).toMatchObject({
        origin: 'https://github.com',
        username: 'user',
        password: 'token123',
        name: 'GitHub',
      });
      expect(typeof result.credentials[0].id).toBe('string');
    });

    it('names credentials on custom ports by host', () => {
      localStorage.setItem(SETTINGS_STORAGE_KEYS.git, JSON.stringify({
        credentials: { 'https://git.example.com:8080': { username: 'user', password: 'token456' } },
      }));
      expect(readGitSettings().credentials[0]).toMatchObject({
        origin: 'https://git.example.com:8080',
        name: 'git.example.com',
      });
    });

    it('defaults when nothing is stored', () => {
      expect(readGitSettings()).toEqual({ credentials: [], coAuthorEnabled: true });
    });
  });

  describe('Deploy settings', () => {
    it('reads what was written', () => {
      writeDeploySettings(sampleDeploySettings);
      expect(readDeploySettings()).toEqual(sampleDeploySettings);
    });

    it('offers the default provider when no settings have been saved', () => {
      expect(readDeploySettings()).toEqual({ providers: DEFAULT_DEPLOY_PROVIDERS });
    });

    it('keeps nothing when saved settings cannot be read', () => {
      // Distinct from having none: handing back the defaults here would
      // quietly replace whatever the user had configured.
      localStorage.setItem(SETTINGS_STORAGE_KEYS.deploy, '{"providers": "not an array"}');
      expect(readDeploySettings()).toEqual({ providers: [] });
      localStorage.setItem(SETTINGS_STORAGE_KEYS.deploy, 'invalid json');
      expect(readDeploySettings()).toEqual({ providers: [] });
    });

    it('migrates a provider saved before the gateway existed', () => {
      localStorage.setItem(SETTINGS_STORAGE_KEYS.deploy, JSON.stringify({
        providers: [{ id: 'shakespeare', name: 'Shakespeare Deploy', type: 'shakespeare', host: 'shakespeare.wtf' }],
      }));
      expect(readDeploySettings().providers[0]).toMatchObject({ id: 'shakespeare', type: 'npanel', domain: 'shakespeare.wtf' });
    });
  });

  describe('migrateLegacySettings', () => {
    let fs: HostFS;

    beforeEach(() => {
      fs = new HostFS();
    });

    afterEach(() => {
      resetLegacySettingsMigration(fs);
      fs.dispose();
    });

    const exists = (path: string) => fs.lstat(path).then(() => true, () => false);

    it('moves every settings file to localStorage, deletes them and the directory', async () => {
      await fs.seed({
        '/config/ai.json': JSON.stringify(sampleAISettings, null, 2),
        '/config/git.json': JSON.stringify(sampleGitSettingsNew, null, 2),
        '/config/deploy.json': JSON.stringify(sampleDeploySettings, null, 2),
      });

      await migrateLegacySettings(fs);

      expect(readAISettings()).toEqual(sampleAISettings);
      expect(readGitSettings()).toEqual(sampleGitSettingsNew);
      expect(readDeploySettings()).toEqual(sampleDeploySettings);
      expect(await exists('/config')).toBe(false);
    });

    it('converts old formats on the way', async () => {
      await fs.seed({ '/config/git.json': JSON.stringify(sampleGitSettingsOld) });
      await migrateLegacySettings(fs);
      const stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEYS.git)!);
      expect(Array.isArray(stored.credentials)).toBe(true);
      expect(stored.credentials[0]).toMatchObject({ origin: 'https://github.com', password: 'token123' });
    });

    it('uses the old configured config path', async () => {
      localStorage.setItem(APP_CONFIG_STORAGE_KEY, JSON.stringify({ theme: 'dark', fsPathConfig: '/settings/' }));
      expect(legacyConfigPath()).toBe('/settings');
      await fs.seed({ '/settings/ai.json': JSON.stringify(sampleAISettings), '/config/ai.json': '{}' });

      await migrateLegacySettings(fs);

      expect(readAISettings()).toEqual(sampleAISettings);
      expect(await exists('/settings')).toBe(false);
      // Only the configured path was ever used.
      expect(await exists('/config/ai.json')).toBe(true);
    });

    it('leaves a file that is not valid JSON, or not valid settings, and keeps the directory', async () => {
      await fs.seed({
        '/config/ai.json': '{"providers": [',
        '/config/git.json': JSON.stringify({ credentials: 'nope' }),
        '/config/deploy.json': JSON.stringify(sampleDeploySettings),
      });
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});

      await migrateLegacySettings(fs);

      expect(localStorage.getItem(SETTINGS_STORAGE_KEYS.ai)).toBeNull();
      expect(localStorage.getItem(SETTINGS_STORAGE_KEYS.git)).toBeNull();
      expect(await fs.readFile('/config/ai.json', 'utf8')).toBe('{"providers": [');
      expect(await exists('/config/git.json')).toBe(true);
      expect(await exists('/config/deploy.json')).toBe(false);
      expect(readDeploySettings()).toEqual(sampleDeploySettings);
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });

    it('keeps what is already stored, and deletes a stale file', async () => {
      writeAISettings(sampleAISettings);
      await fs.seed({ '/config/ai.json': JSON.stringify({ ...sampleAISettings, providers: [] }) });

      await migrateLegacySettings(fs);

      expect(readAISettings()).toEqual(sampleAISettings);
      expect(await exists('/config')).toBe(false);
    });

    it('keeps the file when localStorage refuses it', async () => {
      await fs.seed({ '/config/ai.json': JSON.stringify(sampleAISettings) });
      const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});

      await migrateLegacySettings(fs);

      setItem.mockRestore();
      error.mockRestore();
      expect(await exists('/config/ai.json')).toBe(true);
    });

    it('keeps other files in the directory', async () => {
      await fs.seed({ '/config/ai.json': JSON.stringify(sampleAISettings), '/config/notes.txt': 'mine' });
      await migrateLegacySettings(fs);
      expect(await exists('/config/ai.json')).toBe(false);
      expect(await fs.readFile('/config/notes.txt', 'utf8')).toBe('mine');
    });

    it('does nothing without files, and runs once', async () => {
      await migrateLegacySettings(fs);
      expect(localStorage.getItem(SETTINGS_STORAGE_KEYS.ai)).toBeNull();
      expect(migrateLegacySettings(fs)).toBe(migrateLegacySettings(fs));
    });

    it("doesn't read a settings file that is a symbolic link", async () => {
      await fs.seed({ '/projects/p/x.json': JSON.stringify(sampleAISettings) });
      await fs.mkdirp('/config');
      await fs.symlink('/projects/p/x.json', '/config/ai.json');
      await migrateLegacySettings(fs);
      expect(localStorage.getItem(SETTINGS_STORAGE_KEYS.ai)).toBeNull();
    });
  });
});
