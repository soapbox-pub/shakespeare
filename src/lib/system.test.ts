import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeSystemPrompt, MakeSystemPromptOpts } from './system';
import { JSRuntimeFS } from './JSRuntime';
import { NUser } from '@nostrify/react/login';
import { NostrMetadata } from '@nostrify/nostrify';
import { AppConfig } from '@/contexts/AppContext';
import OpenAI from 'openai';

// Mock the skills module
vi.mock('./skills', () => ({
  getAllSkills: vi.fn(),
}));

// Mock path-browserify
vi.mock('path-browserify', () => ({
  join: (...args: string[]) => args.join('/').replace(/\/+/g, '/'),
}));

import { getAllSkills } from './skills';

// Test configuration
const testConfig: AppConfig = {
  theme: 'light',
  relayMetadata: {
    relays: [
      { url: 'wss://relay.nostr.band', read: true, write: true },
    ],
    updatedAt: 0,
  },
  templates: [{ name: 'MKStack', description: 'Build Nostr clients with React.', url: 'https://gitlab.com/soapbox-pub/mkstack.git' }],
  esmUrl: 'https://esm.shakespeare.diy',
  corsProxy: 'https://proxy.shakespeare.diy/?url={href}',
  gitProxyOrigins: ['https://github.com', 'https://gitlab.com'],
  faviconUrl: 'https://external-content.duckduckgo.com/ip3/{hostname}.ico',
  ngitWebUrl: 'https://nostrhub.io/{naddr}',
  previewDomain: 'iframe.diy',
  language: 'en',
  showcaseEnabled: true,
  showcaseCurator: '',
  graspMetadata: { relays: [{ url: 'wss://git.shakespeare.diy/' }, { url: 'wss://relay.ngit.dev/' }], updatedAt: 0 },
  fsPathProjects: '/projects',
  fsPathTmp: '/tmp',
  fsPathPlugins: '/plugins',
  fsPathTemplates: '/templates',
  sentryDsn: '',
  sentryEnabled: false,
  plausibleDomain: '',
  plausibleEndpoint: '',
};

describe('makeSystemPrompt', () => {
  let mockFs: JSRuntimeFS;
  let baseOpts: MakeSystemPromptOpts;

  beforeEach(() => {
    vi.clearAllMocks();

    // Mock filesystem
    mockFs = {
      readFile: vi.fn(),
      writeFile: vi.fn(),
      readdir: vi.fn(),
      stat: vi.fn(),
      mkdir: vi.fn(),
      rmdir: vi.fn(),
      unlink: vi.fn(),
      rename: vi.fn(),
      exists: vi.fn(),
    } as unknown as JSRuntimeFS;

    // Base options for tests
    baseOpts = {
      tools: [],
      mode: 'agent',
      fs: mockFs,
      cwd: '/projects/test-project',
      config: testConfig,
      defaultConfig: testConfig,
      model: {
        id: 'gpt-4',
        fullId: 'openai/gpt-4',
      },
      provider: {
        id: 'openai',
        name: 'OpenAI',
        baseURL: 'https://api.openai.com/v1',
      },
    };

    // Mock getAllSkills to return empty array by default
    vi.mocked(getAllSkills).mockResolvedValue([]);
  });

  describe('basic system prompt generation', () => {
    it('should generate a basic system prompt in agent mode', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('You are Shakespeare, an expert software extraordinaire');
      expect(result).toContain('Your goal is to work on the project in the current directory');
      expect(result).toContain('explore and understand the project structure');
    });

    it('should generate a basic system prompt in init mode', async () => {
      const result = await makeSystemPrompt({ ...baseOpts, mode: 'init' });

      expect(result).toContain('You are Shakespeare, an expert software extraordinaire');
      expect(result).toContain('The files in the current directory are a template');
      expect(result).toContain('transform this template into a working project');
    });

    it('should include current date', async () => {
      const result = await makeSystemPrompt(baseOpts);

      const currentDate = new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });

      expect(result).toContain(`**Current Date**: ${currentDate}`);
    });

    it('should include current working directory', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('**Current Working Directory**: /projects/test-project');
    });
  });

  describe('user information', () => {
    it('should include logged-out user message when no user is provided', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('The user is not logged in');
      expect(result).toContain('can log into Nostr by clicking the "Login" button');
    });

    it('should include basic user information when user is provided', async () => {
      const user = new NUser(
        'extension',
        'abc123def456',
        {} as NUser['signer']
      );

      const result = await makeSystemPrompt({ ...baseOpts, user });

      expect(result).toContain('The user is logged into Nostr');
      expect(result).toContain('**Nostr pubkey (hex)**: abc123def456');
      expect(result).toContain('**Nostr npub**: npub1');
    });

    it('should include user metadata when provided', async () => {
      const user = new NUser(
        'extension',
        'abc123def456',
        {} as NUser['signer']
      );

      const metadata: NostrMetadata = {
        name: 'Alice',
        about: 'A passionate developer',
        website: 'https://alice.example.com',
        picture: 'https://alice.example.com/avatar.jpg',
        banner: 'https://alice.example.com/banner.jpg',
        nip05: 'alice@example.com',
        lud16: 'alice@getalby.com',
      };

      const result = await makeSystemPrompt({ ...baseOpts, user, metadata });

      expect(result).toContain('**Name**: Alice');
      expect(result).toContain('**About**: A passionate developer');
      expect(result).toContain('**Website**: https://alice.example.com');
      expect(result).toContain('**Avatar**: https://alice.example.com/avatar.jpg');
      expect(result).toContain('**Banner**: https://alice.example.com/banner.jpg');
      expect(result).toContain('**NIP-05**: alice@example.com');
      expect(result).toContain('**Lightning Address**: alice@getalby.com');
    });

    it('should sanitize multiline about text', async () => {
      const user = new NUser(
        'extension',
        'abc123def456',
        {} as NUser['signer']
      );

      const metadata: NostrMetadata = {
        about: 'Line 1\nLine 2\r\nLine 3',
      };

      const result = await makeSystemPrompt({ ...baseOpts, user, metadata });

      expect(result).toContain('**About**: Line 1 Line 2 Line 3');
      expect(result).not.toContain('\n**About**');
    });
  });

  describe('tools section', () => {
    it('should pass tools to template context when no tools are provided', async () => {
      const result = await makeSystemPrompt(baseOpts);

      // Tools are passed to context but not rendered by default template
      expect(result).toBeTruthy();
    });

    it('should pass tools to template context when tools are provided', async () => {
      const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
        {
          type: 'function',
          function: {
            name: 'read_file',
            description: 'Read contents of a file',
            parameters: {},
          },
        },
        {
          type: 'function',
          function: {
            name: 'write_file',
            description: 'Write contents to a file',
            parameters: {},
          },
        },
      ];

      const result = await makeSystemPrompt({ ...baseOpts, tools });

      // Tools are passed to context but not rendered by default template
      expect(result).toBeTruthy();
    });

    it('should render tools with custom template', async () => {
      const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
        {
          type: 'function',
          function: {
            name: 'some_tool',
            description: 'A test tool',
            parameters: {},
          },
        },
      ];

      const customTemplate = '## Available Tools\n{% for tool in tools %}**{{ tool.function.name }}**: {{ tool.function.description or "No description available" }}\n{% endfor %}';

      const result = await makeSystemPrompt({ ...baseOpts, tools, template: customTemplate });

      expect(result).toContain('## Available Tools');
      expect(result).toContain('**some_tool**: A test tool');
    });
  });

  describe('skills section', () => {
    it('should not call getAllSkills when pluginsPath is not provided', async () => {
      const result = await makeSystemPrompt({
        ...baseOpts,
        config: { ...testConfig, fsPathPlugins: '' },
      });

      // Skills are not fetched when pluginsPath is empty
      expect(result).toBeTruthy();
      expect(getAllSkills).not.toHaveBeenCalled();
    });

    it('should fetch skills when pluginsPath is provided but return empty array', async () => {
      vi.mocked(getAllSkills).mockResolvedValue([]);

      const result = await makeSystemPrompt(baseOpts);

      // Skills are passed to context but not rendered by default template
      expect(result).toBeTruthy();
      expect(getAllSkills).toHaveBeenCalledWith(mockFs, '/plugins', '/projects/test-project');
    });

    it('should pass skills to template context when they exist', async () => {
      vi.mocked(getAllSkills).mockResolvedValue([
        {
          name: 'create_component',
          description: 'Create a new React component',
          plugin: 'react-plugin',
          path: '/plugins/react-plugin/skills/create_component.md',
        },
        {
          name: 'setup_routing',
          description: 'Setup React Router',
          plugin: 'react-plugin',
          path: '/plugins/react-plugin/skills/setup_routing.md',
        },
      ]);

      const result = await makeSystemPrompt(baseOpts);

      // Skills are passed to context but not rendered by default template
      expect(result).toBeTruthy();
    });

    it('should handle getAllSkills errors gracefully', async () => {
      vi.mocked(getAllSkills).mockRejectedValue(new Error('Plugin error'));

      const result = await makeSystemPrompt(baseOpts);

      // Should continue with empty skills array
      expect(result).toBeTruthy();
    });
  });

  describe('CORS proxy section', () => {
    it('should include CORS proxy information when provided', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('## Working Around CORS Issues');
      expect(result).toContain('**CORS Proxy URL Template**: `https://proxy.shakespeare.diy/?url={href}`');
    });
  });

  describe('Edit with Shakespeare section', () => {
    it('should show message when no repository URL is configured', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('## Edit with Shakespeare');
      expect(result).toContain('This project does not currently have a repository URL configured');
    });

    it('should include badge code snippets when repository URL is provided', async () => {
      const result = await makeSystemPrompt({
        ...baseOpts,
        repositoryUrl: 'https://github.com/user/repo.git',
      });

      expect(result).toContain('## Edit with Shakespeare');
      expect(result).toContain('[![Edit with Shakespeare]');
      expect(result).toContain('/badge.svg');
      expect(result).toContain('/clone');
      // URL is encoded, so check for the encoded version
      expect(result).toContain('url=https%3A%2F%2Fgithub.com%2Fuser%2Frepo.git');
    });
  });

  describe('README.md inclusion', () => {
    it('should include README.md content when it exists', async () => {
      vi.mocked(mockFs.readFile).mockImplementation(async (path: string) => {
        if (path === '/projects/test-project/README.md') {
          return '# My Project\n\nThis is a test project.';
        }
        throw new Error('File not found');
      });

      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('# My Project');
      expect(result).toContain('This is a test project.');
    });

    it('should continue when README.md does not exist', async () => {
      vi.mocked(mockFs.readFile).mockRejectedValue(new Error('File not found'));

      const result = await makeSystemPrompt(baseOpts);

      expect(result).toBeTruthy();
      expect(result).not.toContain('# My Project');
    });
  });

  describe('AGENTS.md and context files inclusion', () => {
    it('should include AGENTS.md content when it exists', async () => {
      vi.mocked(mockFs.readFile).mockImplementation(async (path: string) => {
        if (path === '/projects/test-project/AGENTS.md') {
          return '# Agent Instructions\n\nFollow these guidelines.';
        }
        throw new Error('File not found');
      });

      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('# Agent Instructions');
      expect(result).toContain('Follow these guidelines.');
    });

    it('should try alternative context files in order', async () => {
      vi.mocked(mockFs.readFile).mockImplementation(async (path: string) => {
        if (path === '/projects/test-project/CONTEXT.md') {
          return '# Context File\n\nProject context.';
        }
        throw new Error('File not found');
      });

      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('# Context File');
      expect(result).toContain('Project context.');
    });

    it('should continue when no context files exist', async () => {
      vi.mocked(mockFs.readFile).mockRejectedValue(new Error('File not found'));

      const result = await makeSystemPrompt(baseOpts);

      expect(result).toBeTruthy();
    });

    it('should try context files in correct order', async () => {
      const readFileCalls: string[] = [];

      vi.mocked(mockFs.readFile).mockImplementation(async (path: string) => {
        readFileCalls.push(path);
        throw new Error('File not found');
      });

      await makeSystemPrompt(baseOpts);

      // Check that AGENTS.md is tried first
      expect(readFileCalls).toContain('/projects/test-project/AGENTS.md');
    });
  });

  describe('complete system prompt structure', () => {
    it('should include all major sections', async () => {
      // Use a valid hex pubkey (64 characters)
      const validPubkey = '0'.repeat(64);
      const user = new NUser('extension', validPubkey, {} as NUser['signer']);
      const result = await makeSystemPrompt({
        ...baseOpts,
        user,
        repositoryUrl: 'https://github.com/test/repo.git',
      });

      expect(result).toContain('# Your Environment');
      expect(result).toContain('## What Shakespeare Is');
      expect(result).toContain('## The User');
      expect(result).toContain('## User Interface');
      expect(result).toContain('## User Actions');
      expect(result).toContain('## Virtual Filesystem Structure');
      expect(result).toContain('## Your Role');
      expect(result).toContain('## Project Templates');
      expect(result).toContain('## Working Around CORS Issues');
      expect(result).toContain('## Edit with Shakespeare');
    });

    it('should include Shakespeare architecture information', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('Browser-Based Storage');
      expect(result).toContain('AI Provider Independence');
      expect(result).toContain('Shakespeare AI Credits');
      expect(result).toContain('Cross-Browser Access');
      expect(result).toContain('No Central Shakespeare Server');
    });

    it('should include user interface description', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('**Homepage**');
      expect(result).toContain('**Project View**');
      expect(result).toContain('**Settings**');
      expect(result).toContain('**Left Pane**: AI chat interface');
      expect(result).toContain('**Right Pane**: Toggles between two views');
    });

    it('should include virtual filesystem structure', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('/projects/');
      // The tmp/ path is in a code block, so check for the exact format
      expect(result).toContain('└── tmp/');
      // Settings and credentials aren't files, so the prompt doesn't point at them
      expect(result).not.toContain('config/');
      expect(result).not.toContain('ai.json');
      expect(result).toContain('Project Isolation');
      expect(result).toContain('Persistent Storage');
    });

    it('should include role description with commit reminder', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('## Your Role');
      expect(result).toContain('Always commit your code changes');
    });
  });

  describe('custom template support', () => {
    it('should render a custom template when provided', async () => {
      const customTemplate = `Hello Shakespeare! Current directory: {{ cwd }}`;

      const result = await makeSystemPrompt({
        ...baseOpts,
        template: customTemplate,
      });

      expect(result).toContain('Hello Shakespeare!');
      expect(result).toContain('Current directory: /projects/test-project');
      expect(result).not.toContain('# Your Environment'); // Should not include default template content
    });

    it('should support conditional logic in custom templates', async () => {
      const customTemplate = `{% if mode === 'init' %}Initializing...{% else %}Working on project{% endif %}`;

      const result = await makeSystemPrompt({
        ...baseOpts,
        mode: 'agent',
        template: customTemplate,
      });

      expect(result).toContain('Working on project');
      expect(result).not.toContain('Initializing');
    });

    it('should provide access to all context variables in custom templates', async () => {
      const user = new NUser(
        'extension',
        'abc123def456',
        {} as NUser['signer']
      );

      const customTemplate = `User: {{ user.pubkey if user else 'none' }}
CWD: {{ cwd }}
Origin: {{ location.origin }}
Skills: {{ skills.length }}`;

      const result = await makeSystemPrompt({
        ...baseOpts,
        user,
        template: customTemplate,
      });

      expect(result).toContain('User: abc123def456');
      expect(result).toContain('CWD: /projects/test-project');
      expect(result).toContain('Origin: http://localhost:3000');
      expect(result).toContain('Skills: 0');
    });
  });

  describe('project template metadata', () => {
    it('should include template name when projectTemplate is provided', async () => {
      const projectTemplate = {
        name: 'MKStack',
        description: 'Build Nostr clients with React.',
        url: 'https://gitlab.com/soapbox-pub/mkstack.git',
      };

      const result = await makeSystemPrompt({
        ...baseOpts,
        projectTemplate,
      });

      expect(result).toContain('**Project Template**: MKStack');
    });

    it('should not include template section when projectTemplate is undefined', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).not.toContain('**Project Template**:');
    });

    it('should make projectTemplate accessible in custom templates', async () => {
      const projectTemplate = {
        name: 'MKStack',
        description: 'Build Nostr clients with React.',
        url: 'https://gitlab.com/soapbox-pub/mkstack.git',
      };

      const customTemplate = `{% if projectTemplate %}Template: {{ projectTemplate.name }} - {{ projectTemplate.description }}{% else %}No template{% endif %}`;

      const result = await makeSystemPrompt({
        ...baseOpts,
        projectTemplate,
        template: customTemplate,
      });

      expect(result).toContain('Template: MKStack - Build Nostr clients with React.');
    });

    it('should handle missing projectTemplate in custom templates', async () => {
      const customTemplate = `{% if projectTemplate %}Template: {{ projectTemplate.name }}{% else %}No template{% endif %}`;

      const result = await makeSystemPrompt({
        ...baseOpts,
        template: customTemplate,
      });

      expect(result).toContain('No template');
    });

    it('should list all available templates from config', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('## Project Templates');
      expect(result).toContain('**Available Templates:**');
      expect(result).toContain('**MKStack**');
      expect(result).toContain('Build Nostr clients with React.');
      expect(result).toContain('https://gitlab.com/soapbox-pub/mkstack.git');
      expect(result).toContain('Settings > AI');
    });

    it('should highlight current template when it matches a configured template', async () => {
      const projectTemplate = {
        name: 'MKStack',
        description: 'Build Nostr clients with React.',
        url: 'https://gitlab.com/soapbox-pub/mkstack.git',
      };

      const result = await makeSystemPrompt({
        ...baseOpts,
        projectTemplate,
      });

      expect(result).toContain('**MKStack** **(CURRENT TEMPLATE)**');
    });

    it('should not highlight any template when current template does not match configured templates', async () => {
      const projectTemplate = {
        name: 'Custom Template',
        description: 'A custom template.',
        url: 'https://example.com/custom-template.git',
      };

      const result = await makeSystemPrompt({
        ...baseOpts,
        projectTemplate,
      });

      expect(result).toContain('**MKStack**');
      expect(result).not.toContain('**(CURRENT TEMPLATE)**');
    });
  });

  describe('model and provider information', () => {
    it('should include model and provider information in the system prompt', async () => {
      const result = await makeSystemPrompt(baseOpts);

      expect(result).toContain('**AI Model**: openai/gpt-4');
    });

    it('should include model information with different provider', async () => {
      const model = {
        id: 'claude-3-opus',
        fullId: 'anthropic/claude-3-opus',
      };

      const provider = {
        id: 'anthropic',
        name: 'Anthropic',
        baseURL: 'https://api.anthropic.com/v1',
      };

      const result = await makeSystemPrompt({
        ...baseOpts,
        model,
        provider,
      });

      expect(result).toContain('**AI Model**: anthropic/claude-3-opus');
    });

    it('should make model and provider objects accessible in custom templates', async () => {
      const model = {
        id: 'claude-3-opus',
        fullId: 'anthropic/claude-3-opus',
      };

      const provider = {
        id: 'anthropic',
        name: 'Anthropic',
        baseURL: 'https://api.anthropic.com/v1',
      };

      const customTemplate = `Model ID: {{ model.id }}
Model Full ID: {{ model.fullId }}
Provider Name: {{ provider.name }}
Provider ID: {{ provider.id }}
Provider Base URL: {{ provider.baseURL }}`;

      const result = await makeSystemPrompt({
        ...baseOpts,
        model,
        provider,
        template: customTemplate,
      });

      expect(result).toContain('Model ID: claude-3-opus');
      expect(result).toContain('Model Full ID: anthropic/claude-3-opus');
      expect(result).toContain('Provider Name: Anthropic');
      expect(result).toContain('Provider ID: anthropic');
      expect(result).toContain('Provider Base URL: https://api.anthropic.com/v1');
    });
  });
});
