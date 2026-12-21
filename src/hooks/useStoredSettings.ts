import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { useFS } from '@/hooks/useFS';
import {
  hasStoredSettings,
  isSettingsStorageEvent,
  migrateLegacySettings,
  readStoredSettings,
  writeStoredSettings,
  type SettingsKind,
  type SettingsTypes,
} from '@/lib/configUtils';

/**
 * Settings kept in localStorage (see `configUtils`), as React state: saved
 * whenever they change, and reloaded when another tab changes them (then
 * `onExternalChange` is called).
 *
 * Stored settings are ready at once. Where there are none yet, an old settings
 * file may still be in the VFS: they're ready once `migrateLegacySettings` has
 * moved it, and are then stored (even as defaults), so later loads don't wait.
 * Nothing is saved before then, so a change can't make the file look stale.
 */
export function useStoredSettings<K extends SettingsKind>(
  kind: K,
  defaults: SettingsTypes[K],
  onExternalChange?: () => void,
): [SettingsTypes[K], Dispatch<SetStateAction<SettingsTypes[K]>>, boolean] {
  type T = SettingsTypes[K];
  const { fs } = useFS();
  const onExternalChangeRef = useRef(onExternalChange);
  useEffect(() => {
    onExternalChangeRef.current = onExternalChange;
  });
  const [stored] = useState(() => hasStoredSettings(kind));
  const [settings, setSettings] = useState<T>(() => (stored ? readStoredSettings(kind) : defaults));
  const [isInitialized, setIsInitialized] = useState(stored);
  // The settings as last loaded or saved, so ones loaded aren't saved straight back.
  const synced = useRef<string | undefined>(stored ? JSON.stringify(settings) : undefined);

  useEffect(() => {
    let cancelled = false;
    // Moves old files (or deletes stale copies) in the background; awaited only without settings.
    const migration = migrateLegacySettings(fs);
    if (stored) return;
    migration.then(() => {
      if (cancelled) return;
      try {
        const loaded = readStoredSettings(kind);
        setSettings(loaded);
        // Stored as they are, even as defaults: they're no longer waiting on a file.
        writeStoredSettings(kind, loaded);
        synced.current = JSON.stringify(loaded);
      } catch (error) {
        console.error(`Failed to initialize ${kind} settings:`, error);
      } finally {
        setIsInitialized(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fs, kind, stored]);

  useEffect(() => {
    if (!isInitialized) return;
    const value = JSON.stringify(settings);
    if (value === synced.current) return;
    synced.current = value;
    try {
      writeStoredSettings(kind, settings);
    } catch (error) {
      console.error(`Failed to save ${kind} settings:`, error);
    }
  }, [settings, isInitialized, kind]);

  useEffect(() => {
    if (!isInitialized) return;
    const onStorage = (event: StorageEvent) => {
      if (!isSettingsStorageEvent(event, kind)) return;
      const loaded = readStoredSettings(kind);
      synced.current = JSON.stringify(loaded);
      setSettings(loaded);
      onExternalChangeRef.current?.();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [isInitialized, kind]);

  return [settings, setSettings, isInitialized];
}
