import { useMemo, type ReactNode } from 'react';
import { DeploySettingsContext, type DeploySettings, type DeployProvider } from '@/contexts/DeploySettingsContext';
import { useStoredSettings } from '@/hooks/useStoredSettings';
import { DEFAULT_DEPLOY_PROVIDERS } from '@/lib/deployProviderPresets';

const DEFAULT_SETTINGS: DeploySettings = {
  providers: [...DEFAULT_DEPLOY_PROVIDERS],
};

export function DeploySettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings, isInitialized] = useStoredSettings('deploy', DEFAULT_SETTINGS);

  const updateSettings = (updates: Partial<DeploySettings>) => {
    setSettings(prev => ({ ...prev, ...updates }));
  };

  const removeProvider = (index: number) => {
    setSettings(prev => ({
      ...prev,
      providers: prev.providers.filter((_, i) => i !== index),
    }));
  };

  const setProviders = (providers: DeployProvider[]) => {
    setSettings(prev => ({ ...prev, providers }));
  };

  const isConfigured = useMemo(() => {
    return settings.providers.length > 0;
  }, [settings.providers]);

  const value = {
    settings,
    updateSettings,
    removeProvider,
    setProviders,
    isConfigured,
    isInitialized,
  };

  return (
    <DeploySettingsContext.Provider value={value}>
      {children}
    </DeploySettingsContext.Provider>
  );
}
