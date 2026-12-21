import { ReactNode } from 'react';
import { GitSettingsContext, type GitSettings, type GitCredential, type GitSettingsContextType } from '@/contexts/GitSettingsContext';
import { useStoredSettings } from '@/hooks/useStoredSettings';

interface GitSettingsProviderProps {
  children: ReactNode;
}

const DEFAULT_SETTINGS: GitSettings = {
  credentials: [],
};

export function GitSettingsProvider({ children }: GitSettingsProviderProps) {
  const [settings, setSettings, isInitialized] = useStoredSettings('git', DEFAULT_SETTINGS);

  const updateSettings = (newSettings: Partial<GitSettings>) => {
    setSettings(prev => ({ ...prev, ...newSettings }));
  };

  const addCredential = (credential: GitCredential) => {
    setSettings(prev => ({
      ...prev,
      credentials: [...prev.credentials, credential],
    }));
  };

  const removeCredential = (id: string) => {
    setSettings(prev => ({
      ...prev,
      credentials: prev.credentials.filter((cred) => cred.id !== id),
    }));
  };

  const setCredentials = (credentials: GitCredential[]) => {
    setSettings(prev => ({
      ...prev,
      credentials,
    }));
  };

  const isConfigured = settings.credentials.length > 0;

  const contextValue: GitSettingsContextType = {
    settings,
    updateSettings,
    addCredential,
    removeCredential,
    setCredentials,
    isConfigured,
    isInitialized,
  };

  return (
    <GitSettingsContext.Provider value={contextValue}>
      {children}
    </GitSettingsContext.Provider>
  );
}