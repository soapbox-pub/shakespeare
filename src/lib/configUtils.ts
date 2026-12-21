import z from 'zod';
import { filteredArray } from '@/lib/schema';
import { AI_PROVIDER_PRESETS } from '@/lib/aiProviderPresets';
import { DEFAULT_DEPLOY_PROVIDERS, migrateDeployProvider } from '@/lib/deployProviderPresets';
import type { JSRuntimeFS } from '@/lib/JSRuntime';
import { REASONING_EFFORTS, type AISettings, type MCPServer } from '@/contexts/AISettingsContext';
import type { GitSettings, GitCredential } from '@/contexts/GitSettingsContext';
import type { DeployProvider, DeploySettings } from '@/contexts/DeploySettingsContext';

const aiProviderSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  baseURL: z.string().url(),
  apiKey: z.string().optional(),
  nostr: z.boolean().optional(),
  proxy: z.boolean().optional(),
  openSecret: z.string().url().optional(),
});

const providerModelSchema = z.string().regex(
  /^[^/]+\/.+$/,
  'Must be in format provider/model (e.g., "openai/gpt-4o")',
);

const mcpServerSchema: z.ZodType<MCPServer> = z.object({
  type: z.literal('streamable-http'),
  url: z.string().url(),
  headers: z.record(z.string(), z.string()).optional(),
});

const aiSettingsSchema = z.object({
  providers: filteredArray(aiProviderSchema),
  recentlyUsedModels: filteredArray(providerModelSchema),
  imageModel: providerModelSchema.optional(),
  mcpServers: z.record(z.string(), mcpServerSchema).optional(),
  reasoningEffort: z.enum([...REASONING_EFFORTS, 'default']).optional().catch(undefined),
});

// New format for git credentials
const gitCredentialSchema = z.object({
  id: z.string(),
  name: z.string(),
  origin: z.string(),
  username: z.string(),
  password: z.string(),
});

// Old format (map of origins to credentials)
const gitCredentialOldSchema = z.object({
  username: z.string(),
  password: z.string(),
});

// Schema that accepts both old and new formats
const gitSettingsSchema = z.object({
  credentials: z.union([
    z.array(gitCredentialSchema), // New format: array
    z.record(z.string(), gitCredentialOldSchema), // Old format: map
  ]),
  name: z.string().optional(),
  email: z.string().optional(),
  coAuthorEnabled: z.boolean().optional(),
});

const baseDeployProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  proxy: z.boolean().optional(),
});

const npanelProviderSchema = baseDeployProviderSchema.extend({
  type: z.literal('npanel'),
  dashboardHost: z.string(),
  domain: z.string(),
  relayUrls: z.array(z.string()),
  blossomServers: z.array(z.string()),
});

const netlifyProviderSchema = baseDeployProviderSchema.extend({
  type: z.literal('netlify'),
  apiKey: z.string(),
  baseURL: z.string().optional(),
});

const vercelProviderSchema = baseDeployProviderSchema.extend({
  type: z.literal('vercel'),
  apiKey: z.string(),
  baseURL: z.string().optional(),
});

const nsiteProviderSchema = baseDeployProviderSchema.extend({
  type: z.literal('nsite'),
  gateway: z.string(),
  relayUrls: z.array(z.string()),
  blossomServers: z.array(z.string()),
});

const cloudflareProviderSchema = baseDeployProviderSchema.extend({
  type: z.literal('cloudflare'),
  apiKey: z.string(),
  accountId: z.string(),
  baseURL: z.string().optional(),
  baseDomain: z.string().optional(),
});

const denoDeployProviderSchema = baseDeployProviderSchema.extend({
  type: z.literal('deno'),
  apiKey: z.string(),
  organizationId: z.string(),
  baseURL: z.string().optional(),
  baseDomain: z.string().optional(),
});

const railwayProviderSchema = baseDeployProviderSchema.extend({
  type: z.literal('railway'),
  apiKey: z.string(),
  baseURL: z.string().optional(),
});

const deployProviderSchema: z.ZodType<DeployProvider> = z.discriminatedUnion('type', [
  npanelProviderSchema,
  netlifyProviderSchema,
  vercelProviderSchema,
  nsiteProviderSchema,
  cloudflareProviderSchema,
  denoDeployProviderSchema,
  railwayProviderSchema,
]);

const deploySettingsSchema = z.object({
  providers: filteredArray(deployProviderSchema),
});

/**
 * Generate a display name for a credential based on its hostname
 */
function generateCredentialName(host: string): string {
  const hostname = host.split(':')[0]; // Remove port if present

  if (hostname === 'github.com') {
    return 'GitHub';
  }

  if (hostname === 'gitlab.com') {
    return 'GitLab';
  }

  // For other hosts, use the hostname as the name
  return hostname;
}

/**
 * Convert old format credentials (map) to new format (array)
 * This is only used for migrating from the old map-based format
 */
function convertCredentialsToNewFormat(
  credentials: Record<string, { username: string; password: string }>
): GitCredential[] {
  return Object.entries(credentials).map(([origin, cred]) => {
    const url = new URL(origin);
    const host = url.host; // Includes port if non-standard

    return {
      id: crypto.randomUUID(),
      name: generateCredentialName(host),
      origin,
      username: cred.username,
      password: cred.password,
    };
  });
}

/**
 * Where Shakespeare's settings live.
 *
 * AI providers and their keys, MCP server headers, Git credentials and deploy
 * keys are kept in localStorage, not in the virtual filesystem. The VFS holds
 * projects, which are untrusted and which the AI, the build and the shell all
 * read and write; keeping credentials out of it means nothing that touches
 * files can reach them. They used to be files in /config (ai.json, git.json,
 * deploy.json), which {@link migrateLegacySettings} moves here.
 *
 * In the service worker there is no localStorage, so the settings a page sends
 * it (`AgentContext`) are kept in memory there instead.
 */
export type SettingsKind = 'ai' | 'git' | 'deploy';

export const SETTINGS_STORAGE_KEYS: Record<SettingsKind, string> = {
  ai: 'shakespeare:settings:ai',
  git: 'shakespeare:settings:git',
  deploy: 'shakespeare:settings:deploy',
};

/** localStorage key of the app config (AppProvider), read here only for the old config path. */
export const APP_CONFIG_STORAGE_KEY = 'nostr:app-config';

type SettingsStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const memory = new Map<string, string>();

const memoryStorage: SettingsStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, value),
  removeItem: (key) => void memory.delete(key),
};

function storage(): SettingsStorage {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
  } catch {
    // Some browsers throw on access to localStorage where it's disabled.
  }
  return memoryStorage;
}

function defaultAISettings(): AISettings {
  return { providers: [], recentlyUsedModels: [], mcpServers: {} };
}

function defaultGitSettings(): GitSettings {
  return { credentials: [], coAuthorEnabled: true };
}

function defaultDeploySettings(): DeploySettings {
  // A copy, so the caller editing its providers can't reach back into the
  // module-level defaults every other caller will be handed.
  return { providers: [...DEFAULT_DEPLOY_PROVIDERS] };
}

/** Validate AI settings; throws if they don't parse. */
export function parseAISettings(data: unknown): AISettings {
  const parsed = aiSettingsSchema.parse(data);
  return {
    ...parsed,
    providers: parsed.providers.map((provider) => {
      let name = provider.name;

      // Fill in name from presets if missing
      if (typeof name !== 'string') {
        const presetProvider = AI_PROVIDER_PRESETS.find(preset => preset.id === provider.id);
        if (presetProvider) {
          name = presetProvider.name;
        }
      }

      // Fallback to id if name is still missing
      if (typeof name !== 'string') {
        name = provider.id;
      }

      return {
        ...provider,
        name,
      };
    }),
    mcpServers: parsed.mcpServers || {},
  };
}

/** Validate Git settings, converting the old map of credentials; throws if they don't parse. */
export function parseGitSettings(data: unknown): GitSettings {
  const parsed = gitSettingsSchema.parse(data);
  const credentials = Array.isArray(parsed.credentials)
    ? parsed.credentials
    : convertCredentialsToNewFormat(parsed.credentials);
  return { ...parsed, credentials };
}

/** Validate deploy settings, migrating old provider shapes; throws if they don't parse. */
export function parseDeploySettings(data: unknown): DeploySettings {
  const raw = data as { providers?: unknown } | null;
  const migrated = {
    ...raw,
    providers: Array.isArray(raw?.providers) ? raw.providers.map(migrateDeployProvider) : raw?.providers,
  };
  return deploySettingsSchema.parse(migrated);
}

function logParseError(label: string, error: unknown): void {
  console.error(`${label} parsing error:`, error instanceof z.ZodError ? error.issues : error);
}

/** Read AI settings */
export function readAISettings(): AISettings {
  const raw = storage().getItem(SETTINGS_STORAGE_KEYS.ai);
  if (raw === null) return defaultAISettings();
  try {
    return parseAISettings(JSON.parse(raw));
  } catch (error) {
    logParseError('AI settings', error);
    return defaultAISettings();
  }
}

/** Write AI settings */
export function writeAISettings(settings: AISettings): void {
  writeSettings('ai', settings);
}

/** Read Git settings */
export function readGitSettings(): GitSettings {
  const raw = storage().getItem(SETTINGS_STORAGE_KEYS.git);
  if (raw === null) return defaultGitSettings();
  try {
    return parseGitSettings(JSON.parse(raw));
  } catch (error) {
    logParseError('Git settings', error);
    return defaultGitSettings();
  }
}

/** Write Git settings */
export function writeGitSettings(settings: GitSettings): void {
  writeSettings('git', settings);
}

/**
 * Read Deploy settings
 *
 * A user with no settings is not the same as a user who removed every
 * provider, and the difference is what a new user sees the first time they open
 * the deploy button: the default gateway, or an empty screen asking them to
 * choose a host. Both used to answer "no providers", so the default had never
 * actually reached anybody — it was written, saved back as an empty list on the
 * next render, and gone.
 */
export function readDeploySettings(): DeploySettings {
  const raw = storage().getItem(SETTINGS_STORAGE_KEYS.deploy);
  if (raw === null) return defaultDeploySettings();
  try {
    return parseDeploySettings(JSON.parse(raw));
  } catch (error) {
    // Settings that exist and cannot be read are a different problem from none:
    // handing back the defaults would silently replace whatever the user had,
    // so this keeps nothing rather than inventing something.
    logParseError('Deploy settings', error);
    return { providers: [] };
  }
}

/** Write Deploy settings */
export function writeDeploySettings(settings: DeploySettings): void {
  writeSettings('deploy', settings);
}

/**
 * Store settings, unless they're already stored as they are: a write that
 * changes nothing then doesn't wake the other tabs (whose `storage` events
 * would otherwise echo back and forth).
 */
function writeSettings(kind: SettingsKind, settings: unknown): void {
  const key = SETTINGS_STORAGE_KEYS[kind];
  const value = JSON.stringify(settings);
  const store = storage();
  if (store.getItem(key) === value) return;
  store.setItem(key, value);
}

export interface SettingsTypes {
  ai: AISettings;
  git: GitSettings;
  deploy: DeploySettings;
}

const READERS: { [K in SettingsKind]: () => SettingsTypes[K] } = {
  ai: () => readAISettings(),
  git: () => readGitSettings(),
  deploy: () => readDeploySettings(),
};

/** Read settings of any kind */
export function readStoredSettings<K extends SettingsKind>(kind: K): SettingsTypes[K] {
  return READERS[kind]();
}

/** Write settings of any kind */
export function writeStoredSettings<K extends SettingsKind>(kind: K, settings: SettingsTypes[K]): void {
  writeSettings(kind, settings);
}

/** Whether these settings have been stored (and so need nothing moved from an old file). */
export function hasStoredSettings(kind: SettingsKind): boolean {
  return storage().getItem(SETTINGS_STORAGE_KEYS[kind]) !== null;
}

/** Whether a `storage` event is for these settings (or clears all of localStorage). */
export function isSettingsStorageEvent(event: StorageEvent, kind: SettingsKind): boolean {
  return event.key === null || event.key === SETTINGS_STORAGE_KEYS[kind];
}

const LEGACY_FILES: Record<SettingsKind, string> = {
  ai: 'ai.json',
  git: 'git.json',
  deploy: 'deploy.json',
};

const PARSERS: Record<SettingsKind, (data: unknown) => unknown> = {
  ai: parseAISettings,
  git: parseGitSettings,
  deploy: parseDeploySettings,
};

/** The directory settings files used to be in: the old "Config path" setting, else /config. */
export function legacyConfigPath(): string {
  try {
    const raw = storage().getItem(APP_CONFIG_STORAGE_KEY);
    const path = raw ? (JSON.parse(raw) as { fsPathConfig?: unknown } | null)?.fsPathConfig : undefined;
    if (typeof path === 'string' && path.startsWith('/')) {
      const trimmed = path.replace(/\/+$/, '');
      if (trimmed) return trimmed;
    }
  } catch {
    // An unreadable app config has no config path of its own.
  }
  return '/config';
}

/**
 * Move one settings file from the VFS to localStorage, then delete the file.
 *
 * - No file: nothing to do.
 * - Nothing stored yet: the file's settings are validated, stored, read back,
 *   and only then is the file deleted. A file that isn't valid JSON, or isn't
 *   valid settings, is left where it is (and logged), so nothing is lost.
 * - Already stored: the file is a stale copy (written by an older version of
 *   Shakespeare still open in another tab), so a valid one is deleted and the
 *   stored settings are kept.
 */
async function migrateFile(fs: JSRuntimeFS, kind: SettingsKind, configPath: string): Promise<void> {
  const path = `${configPath}/${LEGACY_FILES[kind]}`;
  const st = await fs.lstat(path).catch(() => undefined);
  if (!st || !st.isFile()) return;

  let settings: unknown;
  try {
    settings = PARSERS[kind](JSON.parse(await fs.readFile(path, 'utf8')));
  } catch (error) {
    console.error(`Not moving ${path} to localStorage: it can't be read as settings, so it's left in place.`, error);
    return;
  }

  const store = storage();
  const key = SETTINGS_STORAGE_KEYS[kind];
  if (store.getItem(key) === null) {
    const value = JSON.stringify(settings);
    store.setItem(key, value);
    if (store.getItem(key) !== value) {
      console.error(`Not moving ${path}: localStorage didn't keep it.`);
      return;
    }
  }

  await fs.unlink(path);
}

const migrations = new WeakMap<JSRuntimeFS, Map<string, Promise<void>>>();

/**
 * Move settings files from the VFS (/config, or the old configured path) to
 * localStorage, and remove the directory if nothing else is left in it. Safe
 * to run any number of times, and at once from several places: callers share
 * one run per filesystem and path. Never throws; failures are logged and the
 * files stay where they were. Does nothing without localStorage (the service
 * worker), where the files would have nowhere to go.
 */
export function migrateLegacySettings(fs: JSRuntimeFS, configPath = legacyConfigPath()): Promise<void> {
  if (storage() === memoryStorage) return Promise.resolve();
  let runs = migrations.get(fs);
  if (!runs) {
    runs = new Map();
    migrations.set(fs, runs);
  }
  let run = runs.get(configPath);
  if (!run) {
    run = (async () => {
      for (const kind of Object.keys(LEGACY_FILES) as SettingsKind[]) {
        try {
          await migrateFile(fs, kind, configPath);
        } catch (error) {
          console.error(`Failed to move ${kind} settings out of ${configPath}:`, error);
        }
      }
      try {
        const st = await fs.lstat(configPath);
        if (st.isDirectory() && (await fs.readdir(configPath)).length === 0) {
          await fs.rmdir(configPath);
        }
      } catch {
        // No directory, or not empty.
      }
    })();
    runs.set(configPath, run);
  }
  return run;
}

/** Forget past migration runs (for tests). */
export function resetLegacySettingsMigration(fs: JSRuntimeFS): void {
  migrations.delete(fs);
}
