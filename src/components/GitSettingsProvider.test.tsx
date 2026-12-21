import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ReactNode } from 'react';
import { GitSettingsProvider } from './GitSettingsProvider';
import { useGitSettings } from '@/hooks/useGitSettings';
import type { GitCredential } from '@/contexts/GitSettingsContext';
import { HostFS } from '@/test/HostFS';
import { FSProvider } from '@/components/FSProvider';
import { SETTINGS_STORAGE_KEYS } from '@/lib/configUtils';


// Test component that uses the hook
function TestComponent() {
  const { settings, addCredential, removeCredential, setCredentials, isConfigured } = useGitSettings();

  const handleAdd = () => {
    const credential: GitCredential = {
      id: crypto.randomUUID(),
      name: 'GitHub',
      origin: 'https://github.com',
      username: 'git',
      password: 'test-token',
    };
    addCredential(credential);
  };

  const handleUpdate = () => {
    const githubCred = settings.credentials.find(c => c.origin === 'https://github.com');
    if (githubCred) {
      const updatedCredentials = settings.credentials.map((cred) =>
        cred.id === githubCred.id ? { ...cred, password: 'updated-token' } : cred
      );
      setCredentials(updatedCredentials);
    }
  };

  const handleRemove = () => {
    const githubCred = settings.credentials.find(c => c.origin === 'https://github.com');
    if (githubCred) {
      removeCredential(githubCred.id);
    }
  };

  const githubCred = settings.credentials.find(c => c.origin === 'https://github.com');

  return (
    <div>
      <div data-testid="configured">{isConfigured ? 'configured' : 'not-configured'}</div>
      <div data-testid="count">{settings.credentials.length}</div>
      <button onClick={handleAdd}>Add GitHub</button>
      <button onClick={handleUpdate}>Update GitHub</button>
      <button onClick={handleRemove}>Remove GitHub</button>
      {githubCred && (
        <div data-testid="github-creds">
          {githubCred.username}:
          {githubCred.password}
        </div>
      )}
    </div>
  );
}

let fs: HostFS;

function TestWrapper({ children }: { children: ReactNode }) {
  return (
    <FSProvider fs={fs}>
      <GitSettingsProvider>
        {children}
      </GitSettingsProvider>
    </FSProvider>
  );
}

describe('GitSettingsProvider', () => {
  beforeEach(() => {
    localStorage.clear();
    fs = new HostFS();
  });

  afterEach(() => {
    fs.dispose();
  });

  it('provides initial empty state', async () => {
    render(
      <TestWrapper>
        <TestComponent />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId('configured')).toHaveTextContent('not-configured');
      expect(screen.getByTestId('count')).toHaveTextContent('0');
    });
  });

  it('can add credentials', async () => {
    render(
      <TestWrapper>
        <TestComponent />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId('configured')).toHaveTextContent('not-configured');
    });

    fireEvent.click(screen.getByText('Add GitHub'));

    expect(screen.getByTestId('configured')).toHaveTextContent('configured');
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    expect(screen.getByTestId('github-creds')).toHaveTextContent('git:test-token');
  });

  it('can update credentials', async () => {
    render(
      <TestWrapper>
        <TestComponent />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId('configured')).toHaveTextContent('not-configured');
    });

    // First add a credential
    fireEvent.click(screen.getByText('Add GitHub'));
    expect(screen.getByTestId('github-creds')).toHaveTextContent('git:test-token');

    // Then update it
    fireEvent.click(screen.getByText('Update GitHub'));
    expect(screen.getByTestId('github-creds')).toHaveTextContent('git:updated-token');
  });

  it('can remove credentials', async () => {
    render(
      <TestWrapper>
        <TestComponent />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId('configured')).toHaveTextContent('not-configured');
    });

    // First add a credential
    fireEvent.click(screen.getByText('Add GitHub'));
    expect(screen.getByTestId('configured')).toHaveTextContent('configured');
    expect(screen.getByTestId('count')).toHaveTextContent('1');

    // Then remove it
    fireEvent.click(screen.getByText('Remove GitHub'));
    expect(screen.getByTestId('configured')).toHaveTextContent('not-configured');
    expect(screen.getByTestId('count')).toHaveTextContent('0');
  });

  it('persists settings to localStorage', async () => {
    render(
      <TestWrapper>
        <TestComponent />
      </TestWrapper>
    );

    // Ready once the settings are stored (as defaults, there being no old file to move).
    await waitFor(() => {
      expect(localStorage.getItem(SETTINGS_STORAGE_KEYS.git)).not.toBeNull();
    });

    fireEvent.click(screen.getByText('Add GitHub'));

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEYS.git) ?? '{}');
      expect(stored.credentials).toEqual([
        expect.objectContaining({
          origin: 'https://github.com',
          username: 'git',
          password: 'test-token',
        }),
      ]);
    });
  });

  it('loads settings from localStorage', async () => {
    localStorage.setItem(SETTINGS_STORAGE_KEYS.git, JSON.stringify(settings));

    render(
      <TestWrapper>
        <TestComponent />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId('configured')).toHaveTextContent('configured');
      expect(screen.getByTestId('count')).toHaveTextContent('1');
    });
  });

  it('picks up changes made in another tab', async () => {
    render(
      <TestWrapper>
        <TestComponent />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(localStorage.getItem(SETTINGS_STORAGE_KEYS.git)).not.toBeNull();
    });

    const value = JSON.stringify(settings);
    localStorage.setItem(SETTINGS_STORAGE_KEYS.git, value);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: SETTINGS_STORAGE_KEYS.git, newValue: value }));
    });

    await waitFor(() => {
      expect(screen.getByTestId('count')).toHaveTextContent('1');
    });
  });

  it('moves an old git.json out of the VFS', async () => {
    await fs.seed({ '/config/git.json': JSON.stringify(settings) });

    render(
      <TestWrapper>
        <TestComponent />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId('count')).toHaveTextContent('1');
    });
    await expect(fs.lstat('/config')).rejects.toThrow();
    expect(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEYS.git)!).credentials[0].password).toBe('gitlab-token');
  });
});

const settings = {
  credentials: [
    {
      id: '2b0c6f7e-1111-4222-8333-944455556666',
      name: 'GitLab',
      origin: 'https://gitlab.com',
      username: 'git',
      password: 'gitlab-token',
    },
  ],
};
