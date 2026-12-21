import { Settings, RefreshCw, Trash2, XCircle, Loader2, RotateCcw, Cog, Globe, Image, Code, Monitor, Award, Bug, BarChart3, FolderTree, Terminal as TerminalIcon, GitBranch } from "lucide-react";
import { useTranslation } from 'react-i18next';
import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { SettingsPageLayout } from '@/components/SettingsPageLayout';
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { useAppContext } from "@/hooks/useAppContext";
import { useOffline } from "@/hooks/useOffline";
import { useToast } from "@/hooks/useToast";
import { Terminal } from "@/components/Terminal";

export function SystemSettings() {
  const { t } = useTranslation();
  const { config, defaultConfig, updateConfig } = useAppContext();
  const { toast } = useToast();
  const { serviceWorkerRegistration, updateServiceWorker, clearCache } = useOffline();

  const [esmUrlInput, setEsmUrlInput] = useState(config.esmUrl);
  const [corsProxyInput, setCorsProxyInput] = useState(config.corsProxy);
  const [faviconUrlInput, setFaviconUrlInput] = useState(config.faviconUrl);
  const [ngitWebUrlInput, setNgitWebUrlInput] = useState(config.ngitWebUrl);
  const [previewDomainInput, setPreviewDomainInput] = useState(config.previewDomain);
  const [showcaseCuratorInput, setShowcaseCuratorInput] = useState(config.showcaseCurator);
  const [fsPathProjectsInput, setFsPathProjectsInput] = useState(config.fsPathProjects);
  const [fsPathTmpInput, setFsPathTmpInput] = useState(config.fsPathTmp);
  const [fsPathPluginsInput, setFsPathPluginsInput] = useState(config.fsPathPlugins);
  const [fsPathTemplatesInput, setFsPathTemplatesInput] = useState(config.fsPathTemplates);
  const [sentryDsnInput, setSentryDsnInput] = useState(config.sentryDsn);
  const [plausibleDomainInput, setPlausibleDomainInput] = useState(config.plausibleDomain);
  const [plausibleEndpointInput, setPlausibleEndpointInput] = useState(config.plausibleEndpoint);

  // Check which settings differ from defaults
  const isModified = useMemo(() => ({
    esmUrl: config.esmUrl !== defaultConfig.esmUrl,
    corsProxy: config.corsProxy !== defaultConfig.corsProxy,
    faviconUrl: config.faviconUrl !== defaultConfig.faviconUrl,
    ngitWebUrl: config.ngitWebUrl !== defaultConfig.ngitWebUrl,
    previewDomain: config.previewDomain !== defaultConfig.previewDomain,
    showcaseEnabled: config.showcaseEnabled !== defaultConfig.showcaseEnabled,
    showcaseCurator: config.showcaseCurator !== defaultConfig.showcaseCurator,
    fsPathProjects: config.fsPathProjects !== defaultConfig.fsPathProjects,
    fsPathTmp: config.fsPathTmp !== defaultConfig.fsPathTmp,
    fsPathPlugins: config.fsPathPlugins !== defaultConfig.fsPathPlugins,
    fsPathTemplates: config.fsPathTemplates !== defaultConfig.fsPathTemplates,
    sentryDsn: config.sentryDsn !== defaultConfig.sentryDsn,
    plausibleDomain: config.plausibleDomain !== defaultConfig.plausibleDomain,
    plausibleEndpoint: config.plausibleEndpoint !== defaultConfig.plausibleEndpoint,
  }), [config, defaultConfig]);

  // Restore functions - clear the value from config to use the default
  const restoreEsmUrl = () => {
    const defaultValue = defaultConfig.esmUrl;
    setEsmUrlInput(defaultValue);
    updateConfig((current) => {
      const { esmUrl, ...rest } = current;
      return rest;
    });
  };

  const restoreCorsProxy = () => {
    const defaultValue = defaultConfig.corsProxy;
    setCorsProxyInput(defaultValue);
    updateConfig((current) => {
      const { corsProxy, ...rest } = current;
      return rest;
    });
  };

  const restoreFaviconUrl = () => {
    const defaultValue = defaultConfig.faviconUrl;
    setFaviconUrlInput(defaultValue);
    updateConfig((current) => {
      const { faviconUrl, ...rest } = current;
      return rest;
    });
  };

  const restoreNgitWebUrl = () => {
    const defaultValue = defaultConfig.ngitWebUrl;
    setNgitWebUrlInput(defaultValue);
    updateConfig((current) => {
      const { ngitWebUrl, ...rest } = current;
      return rest;
    });
  };

  const restorePreviewDomain = () => {
    const defaultValue = defaultConfig.previewDomain;
    setPreviewDomainInput(defaultValue);
    updateConfig((current) => {
      const { previewDomain, ...rest } = current;
      return rest;
    });
  };

  const restoreShowcaseEnabled = () => {
    updateConfig((current) => {
      const { showcaseEnabled, ...rest } = current;
      return rest;
    });
  };

  const restoreShowcaseCurator = () => {
    const defaultValue = defaultConfig.showcaseCurator;
    setShowcaseCuratorInput(defaultValue);
    updateConfig((current) => {
      const { showcaseCurator, ...rest } = current;
      return rest;
    });
  };

  const restoreFsPathProjects = () => {
    const defaultValue = defaultConfig.fsPathProjects;
    setFsPathProjectsInput(defaultValue);
    updateConfig((current) => {
      const { fsPathProjects, ...rest } = current;
      return rest;
    });
  };

  const restoreFsPathTmp = () => {
    const defaultValue = defaultConfig.fsPathTmp;
    setFsPathTmpInput(defaultValue);
    updateConfig((current) => {
      const { fsPathTmp, ...rest } = current;
      return rest;
    });
  };

  const restoreFsPathPlugins = () => {
    const defaultValue = defaultConfig.fsPathPlugins;
    setFsPathPluginsInput(defaultValue);
    updateConfig((current) => {
      const { fsPathPlugins, ...rest } = current;
      return rest;
    });
  };

  const restoreFsPathTemplates = () => {
    const defaultValue = defaultConfig.fsPathTemplates;
    setFsPathTemplatesInput(defaultValue);
    updateConfig((current) => {
      const { fsPathTemplates, ...rest } = current;
      return rest;
    });
  };

  const restoreSentryDsn = () => {
    const defaultValue = defaultConfig.sentryDsn;
    setSentryDsnInput(defaultValue);
    updateConfig((current) => {
      const { sentryDsn, ...rest } = current;
      return rest;
    });
  };

  const restorePlausibleDomain = () => {
    const defaultValue = defaultConfig.plausibleDomain;
    setPlausibleDomainInput(defaultValue);
    updateConfig((current) => {
      const { plausibleDomain, ...rest } = current;
      return rest;
    });
  };

  const restorePlausibleEndpoint = () => {
    const defaultValue = defaultConfig.plausibleEndpoint;
    setPlausibleEndpointInput(defaultValue);
    updateConfig((current) => {
      const { plausibleEndpoint, ...rest } = current;
      return rest;
    });
  };

  // Service Worker state
  const [swState, setSwState] = useState<string>('');
  const [isUpdatingSW, setIsUpdatingSW] = useState(false);
  const [isUnregisteringSW, setIsUnregisteringSW] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);

  // Monitor Service Worker state
  useEffect(() => {
    if (serviceWorkerRegistration?.active) {
      setSwState(serviceWorkerRegistration.active.state);

      const handleStateChange = () => {
        if (serviceWorkerRegistration.active) {
          setSwState(serviceWorkerRegistration.active.state);
        }
      };

      serviceWorkerRegistration.active.addEventListener('statechange', handleStateChange);

      return () => {
        serviceWorkerRegistration.active?.removeEventListener('statechange', handleStateChange);
      };
    }
  }, [serviceWorkerRegistration]);

  const handleUpdateSW = async () => {
    setIsUpdatingSW(true);
    try {
      await updateServiceWorker();
      toast({
        title: t('serviceWorkerUpdated'),
        description: t('serviceWorkerUpdatedDescription'),
      });
    } catch (error) {
      toast({
        title: t('serviceWorkerUpdateFailed'),
        description: error instanceof Error ? error.message : "Failed to update service worker",
        variant: "destructive",
      });
    } finally {
      setIsUpdatingSW(false);
    }
  };

  const handleUnregisterSW = async () => {
    setIsUnregisteringSW(true);
    try {
      if (serviceWorkerRegistration) {
        const success = await serviceWorkerRegistration.unregister();
        if (success) {
          toast({
            title: t('serviceWorkerUnregistered'),
            description: t('serviceWorkerUnregisteredDescription'),
          });
        } else {
          throw new Error("Failed to unregister service worker");
        }
      }
    } catch (error) {
      toast({
        title: t('serviceWorkerUnregisterFailed'),
        description: error instanceof Error ? error.message : "Failed to unregister service worker",
        variant: "destructive",
      });
    } finally {
      setIsUnregisteringSW(false);
    }
  };

  const handleClearCache = async () => {
    setIsClearingCache(true);
    try {
      await clearCache();
      toast({
        title: t('serviceWorkerCacheCleared'),
        description: t('serviceWorkerCacheClearedDescription'),
      });
    } catch (error) {
      toast({
        title: t('serviceWorkerClearCacheFailed'),
        description: error instanceof Error ? error.message : "Failed to clear cache",
        variant: "destructive",
      });
    } finally {
      setIsClearingCache(false);
    }
  };

  return (
    <SettingsPageLayout
      icon={Settings}
      titleKey="systemSettings"
      descriptionKey="systemSettingsDescription"
      className="space-y-2"
    >
      {/* Service Worker Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="service-worker">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <Cog className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('serviceWorker')}</h4>
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="py-1 space-y-4">
              {serviceWorkerRegistration ? (
                <>
                  {/* Service Worker Status */}
                  <div className="space-y-2">
                    <div className="text-sm space-y-1">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">{t('serviceWorkerStatus')}</span>
                        <span className="font-medium capitalize">{swState || 'Unknown'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">{t('serviceWorkerScope')}</span>
                        <span className="font-mono text-xs">{serviceWorkerRegistration.scope}</span>
                      </div>
                      {serviceWorkerRegistration.active && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">{t('serviceWorkerScriptUrl')}</span>
                          <span className="font-mono text-xs truncate max-w-[200px]" title={serviceWorkerRegistration.active.scriptURL}>
                            {serviceWorkerRegistration.active.scriptURL.split('/').pop()}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Service Worker Controls */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Button
                      onClick={handleUpdateSW}
                      disabled={isUpdatingSW}
                      variant="outline"
                      size="sm"
                      className="w-full sm:w-auto"
                    >
                      {isUpdatingSW ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {t('serviceWorkerUpdating')}
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4" />
                          {t('serviceWorkerUpdate')}
                        </>
                      )}
                    </Button>
                    <Button
                      onClick={handleClearCache}
                      disabled={isClearingCache}
                      variant="outline"
                      size="sm"
                      className="w-full sm:w-auto"
                    >
                      {isClearingCache ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {t('serviceWorkerClearing')}
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-4 w-4" />
                          {t('serviceWorkerClearCache')}
                        </>
                      )}
                    </Button>
                    <Button
                      onClick={handleUnregisterSW}
                      disabled={isUnregisteringSW}
                      variant="destructive"
                      size="sm"
                      className="w-full sm:w-auto"
                    >
                      {isUnregisteringSW ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {t('serviceWorkerUnregistering')}
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4" />
                          {t('serviceWorkerUnregister')}
                        </>
                      )}
                    </Button>
                  </div>
                </>
              ) : (
                <div className="text-sm text-muted-foreground">
                  {t('serviceWorkerNotRegistered')}
                </div>
              )}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* CORS Proxy Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="cors-proxy">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('corsProxy')}</h4>
              {isModified.corsProxy && (
                <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="py-1 space-y-2">
              <div className="flex gap-2">
                <Input
                  id="cors-proxy"
                  type="url"
                  placeholder="https://proxy.shakespeare.diy/?url={href}"
                  value={corsProxyInput}
                  onChange={(e) => {
                    const value = e.target.value;
                    setCorsProxyInput(value);
                    updateConfig((current) => ({
                      ...current,
                      corsProxy: value,
                    }));
                  }}
                  className="flex-1"
                />
                {isModified.corsProxy && (
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={restoreCorsProxy}
                    title={t('restoreToDefault')}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t('corsProxyDescription')}
              </p>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* Favicon URL Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="favicon-url">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <Image className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('faviconUrl')}</h4>
              {isModified.faviconUrl && (
                <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="py-1 space-y-2">
              <div className="flex gap-2">
                <Input
                  id="favicon-url"
                  type="url"
                  placeholder="https://favicon.shakespeare.diy/?url={href}"
                  value={faviconUrlInput}
                  onChange={(e) => {
                    const value = e.target.value;
                    setFaviconUrlInput(value);
                    updateConfig((current) => ({
                      ...current,
                      faviconUrl: value,
                    }));
                  }}
                  className="flex-1"
                />
                {isModified.faviconUrl && (
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={restoreFaviconUrl}
                    title={t('restoreToDefault')}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t('faviconUrlDescription')}
              </p>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* Nostr Git Web URL Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="ngit-web-url">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('ngitWebUrl')}</h4>
              {isModified.ngitWebUrl && (
                <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="py-1 space-y-2">
              <div className="flex gap-2">
                <Input
                  id="ngit-web-url"
                  type="url"
                  placeholder="https://nostrhub.io/{naddr}"
                  value={ngitWebUrlInput}
                  onChange={(e) => {
                    const value = e.target.value;
                    setNgitWebUrlInput(value);
                    updateConfig((current) => ({
                      ...current,
                      ngitWebUrl: value,
                    }));
                  }}
                  className="flex-1"
                />
                {isModified.ngitWebUrl && (
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={restoreNgitWebUrl}
                    title={t('restoreToDefault')}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t('ngitWebUrlDescription')}
              </p>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* JavaScript CDN Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="esm-url">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <Code className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('esmUrl')}</h4>
              {isModified.esmUrl && (
                <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="py-1 space-y-2">
              <div className="flex gap-2">
                <Input
                  id="esm-url"
                  type="url"
                  placeholder="https://esm.sh"
                  value={esmUrlInput}
                  onChange={(e) => {
                    // Strip trailing slash on save.
                    const value = e.target.value;
                    setEsmUrlInput(value);
                    updateConfig((current) => ({
                      ...current,
                      esmUrl: value.replace(/\/+$/, ''),
                    }));
                  }}
                  className="flex-1"
                />
                {isModified.esmUrl && (
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={restoreEsmUrl}
                    title={t('restoreToDefault')}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t('esmUrlDescription')}
              </p>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* Preview Domain Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="preview-domain">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <Monitor className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('previewDomain')}</h4>
              {isModified.previewDomain && (
                <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="py-1 space-y-2">
              <div className="flex gap-2">
                <Input
                  id="preview-domain"
                  type="text"
                  placeholder="iframe.diy"
                  value={previewDomainInput}
                  onChange={(e) => {
                    const value = e.target.value;
                    setPreviewDomainInput(value);
                    updateConfig((current) => ({
                      ...current,
                      previewDomain: value,
                    }));
                  }}
                  className="flex-1"
                />
                {isModified.previewDomain && (
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={restorePreviewDomain}
                    title={t('restoreToDefault')}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t('previewDomainDescription')}
              </p>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* Showcase Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="showcase">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('showcase')}</h4>
              {(isModified.showcaseEnabled || isModified.showcaseCurator) && (
                <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="py-1 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Label htmlFor="showcase-enabled" className="text-sm font-medium">
                    {t('showcaseEnabled')}
                  </Label>
                  {isModified.showcaseEnabled && (
                    <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="showcase-enabled"
                    checked={config.showcaseEnabled}
                    onCheckedChange={(checked) => {
                      updateConfig((current) => ({
                        ...current,
                        showcaseEnabled: checked,
                      }));
                    }}
                  />
                  {isModified.showcaseEnabled && (
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={restoreShowcaseEnabled}
                      title={t('restoreToDefault')}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('showcaseEnabledDescription')}
              </p>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="showcase-curator" className="text-sm font-medium">
                    {t('showcaseCurator')}
                  </Label>
                  {isModified.showcaseCurator && (
                    <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    id="showcase-curator"
                    type="text"
                    placeholder="note1... / nevent1... / naddr1..."
                    value={showcaseCuratorInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      setShowcaseCuratorInput(value);
                      updateConfig((current) => ({
                        ...current,
                        showcaseCurator: value,
                      }));
                    }}
                    className="flex-1"
                  />
                  {isModified.showcaseCurator && (
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={restoreShowcaseCurator}
                      title={t('restoreToDefault')}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('showcaseCuratorDescription')}
                </p>
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* Sentry DSN Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="sentry-dsn">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <Bug className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('sentryDsn')}</h4>
              {isModified.sentryDsn && (
                <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="py-1 space-y-2">
              <div className="flex gap-2">
                <Input
                  id="sentry-dsn"
                  type="text"
                  placeholder="https://..."
                  value={sentryDsnInput}
                  onChange={(e) => {
                    const value = e.target.value;
                    setSentryDsnInput(value);
                    updateConfig((current) => ({
                      ...current,
                      sentryDsn: value,
                    }));
                  }}
                  className="flex-1"
                />
                {isModified.sentryDsn && (
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={restoreSentryDsn}
                    title={t('restoreToDefault')}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t('sentryDsnDescription')}
              </p>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* Plausible Analytics Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="plausible-analytics">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('plausibleAnalytics')}</h4>
              {(isModified.plausibleDomain || isModified.plausibleEndpoint) && (
                <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="py-1 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="plausible-domain" className="text-sm font-medium">
                    {t('plausibleDomain')}
                  </Label>
                  {isModified.plausibleDomain && (
                    <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    id="plausible-domain"
                    type="text"
                    placeholder="example.com"
                    value={plausibleDomainInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      setPlausibleDomainInput(value);
                      updateConfig((current) => ({
                        ...current,
                        plausibleDomain: value,
                      }));
                    }}
                    className="flex-1"
                  />
                  {isModified.plausibleDomain && (
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={restorePlausibleDomain}
                      title={t('restoreToDefault')}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('plausibleDomainDescription')}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="plausible-endpoint" className="text-sm font-medium">
                    {t('plausibleEndpoint')}
                  </Label>
                  {isModified.plausibleEndpoint && (
                    <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    id="plausible-endpoint"
                    type="text"
                    placeholder="https://plausible.example.com/api/event"
                    value={plausibleEndpointInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      setPlausibleEndpointInput(value);
                      updateConfig((current) => ({
                        ...current,
                        plausibleEndpoint: value,
                      }));
                    }}
                    className="flex-1"
                  />
                  {isModified.plausibleEndpoint && (
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={restorePlausibleEndpoint}
                      title={t('restoreToDefault')}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('plausibleEndpointDescription')}
                </p>
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* Filesystem Paths Configuration */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="filesystem-paths">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <FolderTree className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('filesystemPaths')}</h4>
              {(isModified.fsPathProjects || isModified.fsPathTmp || isModified.fsPathPlugins || isModified.fsPathTemplates) && (
                <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
              )}
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-1">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="fs-path-projects" className="text-sm font-medium">
                    {t('projectsDirectory')}
                  </Label>
                  {isModified.fsPathProjects && (
                    <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    id="fs-path-projects"
                    type="text"
                    placeholder="/projects"
                    value={fsPathProjectsInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      setFsPathProjectsInput(value);
                      updateConfig((current) => ({
                        ...current,
                        fsPathProjects: value,
                      }));
                    }}
                    className="flex-1"
                  />
                  {isModified.fsPathProjects && (
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={restoreFsPathProjects}
                      title={t('restoreToDefault')}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="fs-path-tmp" className="text-sm font-medium">
                    {t('temporaryDirectory')}
                  </Label>
                  {isModified.fsPathTmp && (
                    <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    id="fs-path-tmp"
                    type="text"
                    placeholder="/tmp"
                    value={fsPathTmpInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      setFsPathTmpInput(value);
                      updateConfig((current) => ({
                        ...current,
                        fsPathTmp: value,
                      }));
                    }}
                    className="flex-1"
                  />
                  {isModified.fsPathTmp && (
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={restoreFsPathTmp}
                      title={t('restoreToDefault')}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="fs-path-plugins" className="text-sm font-medium">
                    {t('pluginsDirectory')}
                  </Label>
                  {isModified.fsPathPlugins && (
                    <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    id="fs-path-plugins"
                    type="text"
                    placeholder="/plugins"
                    value={fsPathPluginsInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      setFsPathPluginsInput(value);
                      updateConfig((current) => ({
                        ...current,
                        fsPathPlugins: value,
                      }));
                    }}
                    className="flex-1"
                  />
                  {isModified.fsPathPlugins && (
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={restoreFsPathPlugins}
                      title={t('restoreToDefault')}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="fs-path-templates" className="text-sm font-medium">
                    {t('templatesDirectory')}
                  </Label>
                  {isModified.fsPathTemplates && (
                    <div className="h-2 w-2 rounded-full bg-yellow-500" title={t('modified')} />
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    id="fs-path-templates"
                    type="text"
                    placeholder="/templates"
                    value={fsPathTemplatesInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      setFsPathTemplatesInput(value);
                      updateConfig((current) => ({
                        ...current,
                        fsPathTemplates: value,
                      }));
                    }}
                    className="flex-1"
                  />
                  {isModified.fsPathTemplates && (
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={restoreFsPathTemplates}
                      title={t('restoreToDefault')}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* Terminal */}
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="terminal">
          <AccordionTrigger className="px-4 py-3 hover:no-underline">
            <div className="flex items-center gap-2">
              <TerminalIcon className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-medium">{t('terminal')}</h4>
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-0 pb-0">
            <div className="h-[500px]">
              <Terminal cwd="/" />
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </SettingsPageLayout>
  );
}

export default SystemSettings;