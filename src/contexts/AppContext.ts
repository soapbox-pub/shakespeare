import { createContext } from "react";

export type Theme = "dark" | "light" | "system";

export interface RelayMetadata {
  /** List of relays with read/write permissions */
  relays: { url: string; read: boolean; write: boolean }[];
  /** Unix timestamp of when the relay list was last updated */
  updatedAt: number;
}

export interface GraspMetadata {
  /** List of grasp server relays */
  relays: { url: string }[];
  /** Unix timestamp of when the grasp list was last updated */
  updatedAt: number;
}

export interface ProjectTemplate {
  /** Template name */
  name: string;
  /** Template description */
  description: string;
  /** Git repository URL */
  url: string;
}

export interface AppConfig {
  /** Current theme */
  theme: Theme;
  /** NIP-65 relay list metadata */
  relayMetadata: RelayMetadata;
  /** NIP-34 grasp server list metadata */
  graspMetadata: GraspMetadata;
  /** Available project templates */
  templates: ProjectTemplate[];
  /** ESM CDN URL for package imports */
  esmUrl: string;
  /** HTTP proxy used to bypass CORS for AI and Git operations */
  corsProxy: string;
  /** Git origins that should use the CORS proxy (e.g., ["https://github.com", "https://gitlab.com"]) */
  gitProxyOrigins: string[];
  /** Favicon URL template (e.g., "https://external-content.duckduckgo.com/ip3/{hostname}.ico") */
  faviconUrl: string;
  /** Nostr Git web URL template (e.g., "https://nostrhub.io/{naddr}") */
  ngitWebUrl: string;
  /** Preview domain for iframe sandboxing (e.g., "iframe.diy") */
  previewDomain: string;
  /** Selected language */
  language?: string;
  /** Whether to show the showcase section */
  showcaseEnabled: boolean;
  /** NIP-19 identifier (note1, nevent1, or naddr1) pointing at an event with p tags used as curator authors */
  showcaseCurator: string;
  /** VFS path for projects directory */
  fsPathProjects: string;
  /** VFS path for temporary files directory */
  fsPathTmp: string;
  /** VFS path for plugins directory */
  fsPathPlugins: string;
  /** VFS path for templates directory */
  fsPathTemplates: string;
  /** Sentry DSN for error reporting (empty string = disabled) */
  sentryDsn: string;
  /** Whether the user has enabled Sentry error reporting */
  sentryEnabled: boolean;
  /** System prompt EJS template */
  systemPrompt?: string;
  /** Plausible Analytics domain (empty string = disabled). */
  plausibleDomain: string;
  /** Plausible Analytics API endpoint (empty string = use default). */
  plausibleEndpoint: string;
}

export interface AppContextType {
  /** Current application configuration */
  config: AppConfig;
  /** Default application configuration */
  defaultConfig: AppConfig;
  /** Update configuration using a callback that receives current config and returns new config */
  updateConfig: (updater: (currentConfig: Partial<AppConfig>) => Partial<AppConfig>) => void;
}

export const AppContext = createContext<AppContextType | undefined>(undefined);
