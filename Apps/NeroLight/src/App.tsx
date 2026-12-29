import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Lightbulb,
  Link2,
  Monitor,
  Palette,
  Play,
  Power,
  PowerOff,
  RefreshCw,
  Save,
  Search,
  Settings,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { AppearanceDialog, host } from '@nero/platform';
import { api } from './core/api';
import { kelvinToHex, normalizeHex } from './core/color';
import {
  pruneScreenSyncMemory,
  recordScreenSync,
  screenSyncTargets,
  type ScreenSyncMemory,
} from './core/sync';
import {
  PROVIDER_META,
  PROVIDER_ORDER,
  SCENES,
  capabilityLabels,
  clampKelvin,
  filterDevices,
  providerCounts,
  selectedDevices,
  stateSummary,
  supportsAction,
  targetIdsForAction,
} from './core/light';
import type {
  LightAction,
  LightConfig,
  LightDevice,
  LightInfo,
  ProviderId,
  ProviderStatus,
  ScreenMode,
  ScreenSource,
} from './core/types';

type Tab = 'devices' | 'screen' | 'sources' | 'info';
type ToastTone = 'ok' | 'warn' | 'err';

interface DraftConfig {
  goveeApiKey: string;
  goveeLanHosts: string;
  wledHosts: string;
  haUrl: string;
  haToken: string;
}

const UI_KEY = 'nerolight:ui:v1';

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n|,|;/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function draftFromConfig(config: LightConfig): DraftConfig {
  return {
    goveeApiKey: config.goveeApiKey || '',
    goveeLanHosts: (config.goveeLanHosts || []).join('\n'),
    wledHosts: (config.wledHosts || []).join('\n'),
    haUrl: config.homeAssistant?.url || '',
    haToken: config.homeAssistant?.token || '',
  };
}

function settingsPatch(draft: DraftConfig) {
  return {
    goveeApiKey: draft.goveeApiKey.trim(),
    goveeLanHosts: splitLines(draft.goveeLanHosts),
    wledHosts: splitLines(draft.wledHosts),
    homeAssistant: { url: draft.haUrl.trim(), token: draft.haToken.trim() },
  };
}

function loadUiPrefs(): { tab: Tab } {
  try {
    const raw = localStorage.getItem(UI_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { tab?: string };
      if (parsed.tab && ['devices', 'screen', 'sources', 'info'].includes(parsed.tab)) {
        return { tab: parsed.tab as Tab };
      }
    }
  } catch {
    /* ignore */
  }
  return { tab: 'devices' };
}

function ProviderBadge({ provider, small }: { provider: ProviderId; small?: boolean }) {
  const meta = PROVIDER_META[provider];
  return (
    <span className={`nl-provider-badge${small ? ' small' : ''}`} style={{ borderColor: `${meta.color}66`, color: meta.color }}>
      <span className="nl-dot" style={{ background: meta.color }} />
      {meta.short}
    </span>
  );
}

function DeviceCard({
  device,
  selected,
  onToggle,
}: {
  device: LightDevice;
  selected: boolean;
  onToggle: (id: string) => void;
}) {
  const caps = capabilityLabels(device.capabilities);
  const state = device.state || {};
  const swatch = state.colorTempK ? kelvinToHex(state.colorTempK) : state.color || null;
  return (
    <button
      type="button"
      className={`nl-device${selected ? ' selected' : ''}${device.available ? '' : ' unavailable'}`}
      aria-pressed={selected}
      data-testid="nl-device"
      data-device-id={device.id}
      data-provider={device.provider}
      disabled={!device.available}
      onClick={() => onToggle(device.id)}
      title={device.available ? (selected ? 'Auswahl aufheben' : 'Für Steuerung auswählen') : 'Gerät ist nicht erreichbar'}
    >
      <span className="nl-device-top">
        <span className={`nl-check${selected ? ' on' : ''}`}>{selected ? <CheckCircle2 size={15} /> : null}</span>
        <span className="nl-device-name">{device.name}</span>
        <ProviderBadge provider={device.provider} small />
      </span>
      <span className="nl-device-meta">
        {device.room ? `${device.room} · ` : ''}
        {device.model || device.id}
      </span>
      <span className="nl-device-meta nl-mono">{device.address}</span>
      <span className="nl-device-state">
        {swatch && <span className="nl-swatch" style={{ background: device.available ? swatch : '#555' }} />}
        <span>{stateSummary(device)}</span>
      </span>
      <span className="nl-caps">
        {caps.map((c) => (
          <span key={c} className="nl-cap">
            {c}
          </span>
        ))}
      </span>
      {device.detail && <span className="nl-device-detail">{device.detail}</span>}
    </button>
  );
}

export default function App() {
  const initialUi = useMemo(loadUiPrefs, []);
  const [tab, setTab] = useState<Tab>(initialUi.tab);
  const [info, setInfo] = useState<LightInfo | null>(null);
  const [config, setConfig] = useState<LightConfig | null>(null);
  const [draft, setDraft] = useState<DraftConfig>({
    goveeApiKey: '',
    goveeLanHosts: '',
    wledHosts: '',
    haUrl: '',
    haToken: '',
  });
  const [loadError, setLoadError] = useState('');

  const [devices, setDevices] = useState<LightDevice[]>([]);
  const [statuses, setStatuses] = useState<ProviderStatus[]>([]);
  const [scannedAt, setScannedAt] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [providerFilter, setProviderFilter] = useState<ProviderId | 'all'>('all');

  const [brightness, setBrightness] = useState(50);
  const [color, setColor] = useState('#FFC24D');
  const [colorInput, setColorInput] = useState('#FFC24D');
  const [kelvin, setKelvin] = useState(3000);
  const [busy, setBusy] = useState('');
  const colorDirtyRef = useRef(false);

  const [toast, setToast] = useState<{ msg: string; tone: ToastTone } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const notify = useCallback((msg: string, tone: ToastTone = 'ok') => {
    setToast({ msg, tone });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  const [appearanceOpen, setAppearanceOpen] = useState(false);

  /* Einstellungen */
  const [saving, setSaving] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<{ msg: string; tone: ToastTone } | null>(null);
  const [hueHost, setHueHost] = useState('');
  const [pairing, setPairing] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<string[]>([]);
  const [showKey, setShowKey] = useState(false);
  const [showToken, setShowToken] = useState(false);

  /* Bildschirm-Sync */
  const [screenRunning, setScreenRunning] = useState(false);
  const [displays, setDisplays] = useState<ScreenSource[]>([]);
  const [displaysLoading, setDisplaysLoading] = useState(false);
  const [screenDisplayId, setScreenDisplayId] = useState('');
  const [screenMode, setScreenMode] = useState<ScreenMode>('average');
  const [screenInterval, setScreenInterval] = useState(250);
  const [screenLive, setScreenLive] = useState<{ hex: string; at: number; r?: number; g?: number; b?: number } | null>(null);
  const [screenError, setScreenError] = useState('');
  const [screenBusyMsg, setScreenBusyMsg] = useState('');
  const screenMemoryRef = useRef<ScreenSyncMemory>({ sent: {} });

  useEffect(() => {
    let alive = true;
    Promise.all([api.info().catch(() => null), api.configGet().catch(() => null)])
      .then(([infoRes, configRes]) => {
        if (!alive) return;
        if (infoRes) setInfo(infoRes);
        if (configRes && configRes.ok) {
          setConfig(configRes.config);
          setDraft(draftFromConfig(configRes.config));
          setSelected(new Set(configRes.config.selectedDevices || []));
          setScreenDisplayId(configRes.config.screen?.displayId || '');
          setScreenMode(configRes.config.screen?.mode === 'dominant' ? 'dominant' : 'average');
          setScreenInterval(Number(configRes.config.screen?.intervalMs) || 250);
        } else {
          setLoadError('Einstellungen konnten nicht geladen werden.');
        }
      })
      .catch((e) => {
        if (alive) setLoadError(String((e as Error)?.message || e));
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const devicesRef = useRef(devices);
  devicesRef.current = devices;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const changeTab = (next: Tab) => {
    setTab(next);
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({ tab: next }));
    } catch {
      /* ignore */
    }
  };

  /* ------------------------- Suche & Auswahl ------------------------- */

  const persistSelected = useCallback((next: Set<string>) => {
    void api
      .configSet({ selectedDevices: [...next] })
      .then((res) => {
        if (res && res.ok) setConfig(res.config);
      })
      .catch(() => undefined);
  }, []);

  const scan = useCallback(async () => {
    if (scanning) return;
    setScanning(true);
    setScanError('');
    try {
      const res = await api.scan();
      if (!res.ok) {
        setScanError(res.error || 'Suche fehlgeschlagen.');
        notify(res.error || 'Suche fehlgeschlagen.', 'err');
        return;
      }
      setDevices(res.devices);
      setStatuses(res.providers);
      setScannedAt(res.scannedAt);
      const availableIds = new Set(res.devices.filter((d) => d.available).map((d) => d.id));
      setSelected((prev) => {
        const next = new Set([...prev].filter((id) => availableIds.has(id)));
        persistSelected(next);
        return next;
      });
      if (res.devices.length === 0) notify('Keine Geräte gefunden. Prüfe die Quellen unter „Quellen“.', 'warn');
      else notify(`${res.devices.length} Gerät(e) gefunden.`, 'ok');
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      setScanError(msg);
      notify(`Suche fehlgeschlagen: ${msg}`, 'err');
    } finally {
      setScanning(false);
    }
  }, [notify, persistSelected, scanning]);

  const toggleSelect = useCallback(
    (id: string) => {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        persistSelected(next);
        return next;
      });
    },
    [persistSelected],
  );

  const selectAllVisible = useCallback(() => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const d of devicesRef.current) {
        if (d.available) next.add(d.id);
      }
      persistSelected(next);
      return next;
    });
  }, [persistSelected]);

  const clearSelection = useCallback(() => {
    const next = new Set<string>();
    setSelected(next);
    persistSelected(next);
  }, [persistSelected]);

  const visibleDevices = useMemo(() => filterDevices(devices, query, providerFilter), [devices, query, providerFilter]);
  const counts = useMemo(() => providerCounts(devices), [devices]);
  const selectedList = useMemo(() => selectedDevices(devices, selected), [devices, selected]);
  const selectedKey = selectedList.map((d) => d.id).join('|');

  // Regler mit dem ersten ausgewählten Gerät abgleichen, wenn sich die Auswahl ändert.
  useEffect(() => {
    const first = selectedList.find((d) => d.available);
    if (!first) return;
    const s = first.state || {};
    if (typeof s.brightness === 'number') setBrightness(Math.round(s.brightness));
    if (s.color) {
      setColor(s.color);
      setColorInput(s.color);
    }
    if (s.colorTempK) setKelvin(Math.round(s.colorTempK));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  /* ------------------------- Steuerung ------------------------- */

  const targetsFor = useCallback(
    (action: LightAction) => targetIdsForAction(devicesRef.current, selectedRef.current, action),
    [],
  );

  const applyStates = useCallback((results: { id: string; ok: boolean; state?: LightDevice['state'] }[]) => {
    const updates = new Map<string, LightDevice['state']>();
    for (const r of results) {
      if (r.ok && r.state) updates.set(r.id, r.state);
    }
    if (!updates.size) return;
    setDevices((prev) => prev.map((d) => (updates.has(d.id) ? { ...d, state: updates.get(d.id) as LightDevice['state'] } : d)));
  }, []);

  const runAction = useCallback(
    async (action: LightAction, value: boolean | number | string): Promise<boolean> => {
      if (busy) return false;
      const ids = targetsFor(action);
      if (!ids.length) {
        notify('Kein ausgewähltes Gerät unterstützt diese Funktion.', 'warn');
        return false;
      }
      setBusy(action);
      try {
        const res = await api.control(ids, action, value);
        if (!res.results || !res.results.length) {
          notify(res.error || 'Befehl fehlgeschlagen.', 'err');
          return false;
        }
        applyStates(res.results);
        const okCount = res.results.filter((r) => r.ok).length;
        const firstFail = res.results.find((r) => !r.ok);
        if (okCount === res.results.length) {
          notify(res.results.length === 1 ? res.results[0].message || 'Befehl gesendet.' : `Befehl an ${okCount} Geräte gesendet.`, 'ok');
          return true;
        }
        if (okCount > 0) {
          notify(`${okCount} von ${res.results.length} Geräten erfolgreich. ${firstFail?.message || ''}`.trim(), 'warn');
        } else {
          notify(firstFail?.message || res.error || 'Befehl fehlgeschlagen.', 'err');
        }
        return okCount > 0;
      } catch (e) {
        notify(`Befehl fehlgeschlagen: ${String((e as Error)?.message || e)}`, 'err');
        return false;
      } finally {
        setBusy('');
      }
    },
    [applyStates, busy, notify, targetsFor],
  );

  const powerTargets = selectedList.filter((d) => d.available && d.capabilities.power).length;
  const brightnessTargets = selectedList.filter((d) => d.available && d.capabilities.brightness).length;
  const colorTargets = selectedList.filter((d) => d.available && d.capabilities.color).length;
  const tempDevices = selectedList.filter((d) => d.available && d.capabilities.colorTemp);
  const tempRange = useMemo(() => {
    if (!tempDevices.length) return { min: 2000, max: 6500 };
    const min = Math.max(...tempDevices.map((d) => Number(d.capabilities.colorTempMin) || 2000));
    const max = Math.min(...tempDevices.map((d) => Number(d.capabilities.colorTempMax) || 6500));
    if (min >= max) return { min: 2000, max: 6500 };
    return { min: Math.round(min), max: Math.round(max) };
  }, [tempDevices]);

  useEffect(() => {
    if (kelvin < tempRange.min) setKelvin(tempRange.min);
    else if (kelvin > tempRange.max) setKelvin(tempRange.max);
  }, [kelvin, tempRange]);

  const kelvinValue = clampKelvin(kelvin, {
    power: true,
    brightness: true,
    color: true,
    colorTemp: true,
    colorTempMin: tempRange.min,
    colorTempMax: tempRange.max,
  });

  /* ------------------------- Bildschirm-Sync ------------------------- */

  const persistScreen = useCallback(
    (patch: Partial<LightConfig['screen']>) => {
      const next = {
        displayId: patch.displayId ?? screenDisplayId,
        mode: patch.mode ?? screenMode,
        intervalMs: patch.intervalMs ?? screenInterval,
      };
      void api
        .configSet({ screen: next })
        .then((res) => {
          if (res && res.ok) setConfig(res.config);
        })
        .catch(() => undefined);
    },
    [screenDisplayId, screenInterval, screenMode],
  );

  const loadDisplays = useCallback(async (): Promise<ScreenSource[]> => {
    setDisplaysLoading(true);
    try {
      const res = await api.screenSources();
      if (!res.ok) {
        setScreenError(res.error || 'Bildschirme konnten nicht gelesen werden.');
        return [];
      }
      setDisplays(res.displays);
      setScreenError('');
      return res.displays;
    } catch (e) {
      setScreenError(String((e as Error)?.message || e));
      return [];
    } finally {
      setDisplaysLoading(false);
    }
  }, []);

  const startScreenSync = useCallback(async () => {
    setScreenBusyMsg('');
    const targets = targetIdsForAction(devicesRef.current, selectedRef.current, 'color');
    if (!targets.length) {
      notify('Bitte zuerst ein farbfähiges Gerät auswählen.', 'warn');
      return;
    }
    const list = displays.length ? displays : await loadDisplays();
    if (!list.length) {
      setScreenBusyMsg('Keine Bildschirmquelle verfügbar.');
      notify('Keine Bildschirmquelle verfügbar.', 'err');
      return;
    }
    const chosen = list.find((d) => d.id === screenDisplayId) || list.find((d) => d.primary) || list[0];
    if (chosen.id !== screenDisplayId) {
      setScreenDisplayId(chosen.id);
      persistScreen({ displayId: chosen.id });
    }
    setScreenError('');
    screenMemoryRef.current = { sent: {} };
    setScreenRunning(true);
  }, [displays, loadDisplays, notify, persistScreen, screenDisplayId]);

  const stopScreenSync = useCallback(() => {
    screenMemoryRef.current = { sent: {} };
    setScreenRunning(false);
    setScreenBusyMsg('');
  }, []);

  useEffect(() => {
    if (!screenRunning) return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      if (cancelled) return;
      const targets = targetIdsForAction(devicesRef.current, selectedRef.current, 'color');
      const memory = screenMemoryRef.current;
      pruneScreenSyncMemory(memory, targets);
      if (!targets.length) {
        setScreenRunning(false);
        setScreenError('Kein ausgewähltes farbfähiges Gerät mehr – Sync gestoppt.');
        return;
      }
      let sampleOk = false;
      try {
        const sample = await api.screenSample(screenDisplayId, screenMode);
        if (cancelled) return;
        if (sample.ok && sample.hex) {
          sampleOk = true;
          const hex = normalizeHex(sample.hex) || sample.hex;
          setScreenLive({ hex, at: Date.now(), r: sample.r, g: sample.g, b: sample.b });
          setScreenError('');
          // Nur Geräte beliefern, die diese Farbe noch nicht haben – neue Ziele und zuvor
          // fehlgeschlagene Geräte bekommen sie auch bei ruhigem Bildschirm.
          const due = screenSyncTargets(memory, targets, hex);
          if (due.length) {
            const res = await api.control(due, 'color', hex);
            if (cancelled) return;
            if (res.results && res.results.length) {
              applyStates(res.results);
              for (const r of res.results) {
                if (r.ok) recordScreenSync(memory, [r.id], hex);
              }
            }
            if (!res.ok) {
              const fail = res.results?.find((r) => !r.ok);
              setScreenError(fail?.message || res.error || 'Senden der Bildschirmfarbe fehlgeschlagen.');
            }
          }
        } else {
          setScreenError(sample.error || 'Bildschirmfarbe konnte nicht gelesen werden.');
        }
      } catch (e) {
        if (!cancelled) setScreenError(String((e as Error)?.message || e));
      }
      if (cancelled) return;
      timer = window.setTimeout(tick, sampleOk ? Math.max(100, screenInterval) : Math.max(1000, screenInterval));
    };
    timer = window.setTimeout(tick, 60);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [screenRunning, screenDisplayId, screenMode, screenInterval, applyStates]);

  const changeScreenMode = (mode: ScreenMode) => {
    setScreenMode(mode);
    persistScreen({ mode });
  };
  const changeScreenInterval = (ms: number) => {
    setScreenInterval(ms);
    persistScreen({ intervalMs: ms });
  };
  const changeScreenDisplay = (id: string) => {
    setScreenDisplayId(id);
    persistScreen({ displayId: id });
  };

  /* ------------------------- Einstellungen ------------------------- */

  const saveSettings = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setSettingsMsg(null);
    try {
      const res = await api.configSet(settingsPatch(draft));
      if (!res.ok) {
        setSettingsMsg({ msg: res.error || 'Speichern fehlgeschlagen.', tone: 'err' });
        return;
      }
      setConfig(res.config);
      setDraft(draftFromConfig(res.config));
      setSettingsMsg({ msg: 'Einstellungen gespeichert. Mit „Jetzt suchen“ Geräte einlesen.', tone: 'ok' });
      notify('Einstellungen gespeichert.', 'ok');
    } catch (e) {
      setSettingsMsg({ msg: `Speichern fehlgeschlagen: ${String((e as Error)?.message || e)}`, tone: 'err' });
    } finally {
      setSaving(false);
    }
  }, [draft, notify, saving]);

  const saveAndScan = useCallback(async () => {
    setSaving(true);
    setSettingsMsg(null);
    try {
      const res = await api.configSet(settingsPatch(draft));
      if (res.ok) {
        setConfig(res.config);
        setDraft(draftFromConfig(res.config));
      }
    } catch {
      /* Suche startet trotzdem mit der gespeicherten Konfiguration */
    } finally {
      setSaving(false);
    }
    changeTab('devices');
    void scan();
  }, [draft, scan]);

  const pairHue = useCallback(
    async (rawHost?: string) => {
      const target = (rawHost ?? hueHost).trim();
      if (!target) {
        setSettingsMsg({ msg: 'Bitte zuerst eine Bridge-Adresse eingeben oder suchen.', tone: 'warn' });
        return;
      }
      if (pairing) return;
      setPairing(target);
      setSettingsMsg(null);
      try {
        const res = await api.huePair(target);
        if (!res.ok || !res.config) {
          setSettingsMsg({ msg: res.error || 'Kopplung fehlgeschlagen.', tone: 'err' });
          return;
        }
        setConfig(res.config);
        setHueHost('');
        setSettingsMsg({ msg: 'Bridge gekoppelt. Nach dem Speichern/Suchen erscheinen die Hue-Leuchten.', tone: 'ok' });
        notify('Hue-Bridge gekoppelt.', 'ok');
      } catch (e) {
        setSettingsMsg({ msg: `Kopplung fehlgeschlagen: ${String((e as Error)?.message || e)}`, tone: 'err' });
      } finally {
        setPairing('');
      }
    },
    [hueHost, notify, pairing],
  );

  const removeHueBridge = useCallback(
    async (hostToRemove: string) => {
      if (!config) return;
      const next = (config.hueBridges || []).filter((b) => b.host !== hostToRemove);
      try {
        const res = await api.configSet({ hueBridges: next });
        if (res.ok) {
          setConfig(res.config);
          setSettingsMsg({ msg: 'Bridge entfernt.', tone: 'ok' });
        } else {
          setSettingsMsg({ msg: res.error || 'Bridge konnte nicht entfernt werden.', tone: 'err' });
        }
      } catch (e) {
        setSettingsMsg({ msg: String((e as Error)?.message || e), tone: 'err' });
      }
    },
    [config],
  );

  const discoverHue = useCallback(async () => {
    if (discovering) return;
    setDiscovering(true);
    setSettingsMsg(null);
    try {
      const res = await api.hueDiscover();
      if (!res.ok) {
        setSettingsMsg({ msg: res.error || 'Bridge-Suche fehlgeschlagen.', tone: 'err' });
        return;
      }
      setDiscovered(res.bridges);
      if (res.bridges.length === 1) setHueHost(res.bridges[0]);
      setSettingsMsg({
        msg: res.bridges.length
          ? `${res.bridges.length} Hue-Bridge(s) im Netzwerk gefunden.`
          : 'Keine Bridge per SSDP gefunden – IP-Adresse der Bridge manuell eingeben (z. B. in der FritzBox).',
        tone: res.bridges.length ? 'ok' : 'warn',
      });
    } catch (e) {
      setSettingsMsg({ msg: String((e as Error)?.message || e), tone: 'err' });
    } finally {
      setDiscovering(false);
    }
  }, [discovering]);

  /* ------------------------- Darstellung ------------------------- */

  const tabTitle: Record<Tab, string> = {
    devices: 'Geräte',
    screen: 'Bildschirm-Sync',
    sources: 'Quellen',
    info: 'Info',
  };

  const formattedScan = scannedAt
    ? new Date(scannedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';

  return (
    <div className="n-app nl-app" data-testid="nl-app">
      <header className="n-titlebar nl-titlebar">
        <div className="n-brand">
          <span className="n-logo nl-logo">
            <Lightbulb size={17} />
          </span>
          <span>
            NeroLight <span className="n-brand-sub">Lichtsteuerung</span>
          </span>
        </div>
        <div className="n-grow" />
        <button
          type="button"
          className="n-btn primary sm"
          data-testid="nl-scan-btn"
          disabled={scanning}
          title="Geräte aller konfigurierten Quellen suchen"
          onClick={() => void scan()}
        >
          <RefreshCw size={14} className={scanning ? 'nl-spin' : ''} /> {scanning ? 'Suche läuft …' : 'Geräte suchen'}
        </button>
        <button
          type="button"
          className="n-btn icon sm"
          title="Design & Hintergrund"
          aria-label="Design & Hintergrund"
          onClick={() => setAppearanceOpen(true)}
        >
          <Palette size={15} />
        </button>
      </header>

      <nav className="nl-tabs" role="tablist" aria-label="Bereiche">
        {(['devices', 'screen', 'sources', 'info'] as Tab[]).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`nl-tab${tab === id ? ' active' : ''}`}
            data-testid={`nl-tab-${id}`}
            onClick={() => changeTab(id)}
          >
            {id === 'devices' && <Lightbulb size={14} />}
            {id === 'screen' && <Monitor size={14} />}
            {id === 'sources' && <Settings size={14} />}
            {id === 'info' && <Info size={14} />}
            {tabTitle[id]}
            {id === 'devices' && devices.length > 0 && <span className="nl-tab-count">{devices.length}</span>}
          </button>
        ))}
        <div className="n-grow" />
        <span className="nl-head-status">
          {selectedList.length > 0
            ? `${selectedList.length} ausgewählt · ${selectedList.filter((d) => d.available).length} erreichbar`
            : devices.length > 0
              ? 'Keine Geräte ausgewählt'
              : ''}
        </span>
      </nav>

      <main className="nl-main" data-testid={`nl-panel-${tab}`}>
        {loadError && (
          <div className="nl-banner err" role="alert">
            <AlertTriangle size={15} /> {loadError}
          </div>
        )}

        {tab === 'devices' && (
          <div className="nl-devices-layout">
            <section className="n-panel nl-deck" aria-label="Steuerung">
              <div className="nl-deck-head">
                <h2>
                  <Sparkles size={15} /> Steuerung
                </h2>
                <span className="n-small n-muted">
                  {selectedList.length
                    ? `${selectedList.length} Gerät(e) ausgewählt`
                    : 'Geräte unten auswählen – Mehrfachauswahl möglich'}
                </span>
              </div>

              <div className="nl-deck-row">
                <div className="nl-deck-group">
                  <span className="nl-group-label">Ein / Aus</span>
                  <div className="nl-btn-row">
                    <button
                      type="button"
                      className="n-btn primary"
                      data-testid="nl-power-on"
                      disabled={!!busy || powerTargets === 0}
                      onClick={() => void runAction('power', true)}
                    >
                      <Power size={15} /> Einschalten
                    </button>
                    <button
                      type="button"
                      className="n-btn"
                      data-testid="nl-power-off"
                      disabled={!!busy || powerTargets === 0}
                      onClick={() => void runAction('power', false)}
                    >
                      <PowerOff size={15} /> Ausschalten
                    </button>
                  </div>
                  <span className="nl-hint">Für {powerTargets} ausgewählte ein-/ausschaltbare Geräte</span>
                </div>

                <div className="nl-deck-group grow">
                  <span className="nl-group-label">
                    <Sun size={13} /> Helligkeit <strong className="nl-value">{brightness} %</strong>
                  </span>
                  <div className="nl-slider-row">
                    <input
                      type="range"
                      className="nl-range"
                      min={0}
                      max={100}
                      step={1}
                      value={brightness}
                      data-testid="nl-brightness"
                      disabled={brightnessTargets === 0}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      onPointerUp={() => void runAction('brightness', brightness)}
                      onKeyUp={(e) => {
                        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
                          void runAction('brightness', brightness);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="n-btn sm"
                      disabled={!!busy || brightnessTargets === 0}
                      onClick={() => void runAction('brightness', brightness)}
                    >
                      Setzen
                    </button>
                  </div>
                  <span className="nl-hint">Für {brightnessTargets} Gerät(e) mit Helligkeitssteuerung</span>
                </div>

                <div className="nl-deck-group">
                  <span className="nl-group-label">Farbe</span>
                  <div className="nl-color-row">
                    <input
                      type="color"
                      className="nl-color-input"
                      value={colorInput}
                      aria-label="Farbe wählen"
                      data-testid="nl-color-input"
                      disabled={colorTargets === 0}
                      onChange={(e) => {
                        colorDirtyRef.current = true;
                        setColorInput(e.target.value.toUpperCase());
                        setColor(e.target.value.toUpperCase());
                      }}
                      onBlur={() => {
                        // Nur senden, wenn der Nutzer die Farbe tatsächlich geändert hat.
                        if (!colorDirtyRef.current) return;
                        colorDirtyRef.current = false;
                        const hex = normalizeHex(colorInput);
                        if (hex) void runAction('color', hex);
                      }}
                    />
                    <input
                      type="text"
                      className="n-input nl-hex-input"
                      value={colorInput}
                      maxLength={7}
                      aria-label="Farbe als Hex-Wert"
                      disabled={colorTargets === 0}
                      onChange={(e) => {
                        colorDirtyRef.current = true;
                        setColorInput(e.target.value.toUpperCase());
                        const hex = normalizeHex(e.target.value);
                        if (hex) setColor(hex);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          colorDirtyRef.current = false;
                          const hex = normalizeHex(colorInput);
                          if (hex) void runAction('color', hex);
                          else notify('Ungültiger Hex-Wert (z. B. #FF8800).', 'warn');
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="n-btn sm"
                      data-testid="nl-color-send"
                      disabled={!!busy || colorTargets === 0}
                      onClick={() => {
                        colorDirtyRef.current = false;
                        void runAction('color', color);
                      }}
                    >
                      Senden
                    </button>
                  </div>
                  <span className="nl-hint">Für {colorTargets} farbfähige(s) Gerät(e)</span>
                </div>
              </div>

              <div className="nl-deck-row">
                <div className="nl-deck-group grow">
                  <span className="nl-group-label">
                    <Lightbulb size={13} /> Weißton <strong className="nl-value">{kelvinValue} K</strong>
                    <span
                      className="nl-swatch"
                      style={{ background: kelvinToHex(kelvinValue) }}
                      title="Farbvorschau"
                    />
                  </span>
                  <div className="nl-slider-row">
                    <input
                      type="range"
                      className="nl-range nl-range-kelvin"
                      min={tempRange.min}
                      max={tempRange.max}
                      step={50}
                      value={kelvinValue}
                      data-testid="nl-kelvin"
                      disabled={tempDevices.length === 0}
                      onChange={(e) => setKelvin(Number(e.target.value))}
                      onPointerUp={() => void runAction('colorTemp', kelvinValue)}
                      onKeyUp={(e) => {
                        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
                          void runAction('colorTemp', kelvinValue);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="n-btn sm"
                      disabled={!!busy || tempDevices.length === 0}
                      onClick={() => void runAction('colorTemp', kelvinValue)}
                    >
                      Setzen
                    </button>
                  </div>
                  <div className="nl-range-labels">
                    <span>Warm {tempRange.min} K</span>
                    <span>Kalt {tempRange.max} K</span>
                  </div>
                  <span className="nl-hint">Für {tempDevices.length} Gerät(e) mit Weißton-Steuerung</span>
                </div>

                <div className="nl-deck-group grow">
                  <span className="nl-group-label">
                    <Sparkles size={13} /> Szenen
                  </span>
                  <div className="nl-scenes">
                    {SCENES.map((scene) => {
                      const count = selectedList.filter(
                        (d) => d.available && supportsAction(d.capabilities, scene.action),
                      ).length;
                      return (
                        <button
                          key={scene.id}
                          type="button"
                          className="nl-scene"
                          disabled={!!busy || count === 0}
                          title={count ? `Auf ${count} Gerät(e) anwenden` : 'Kein ausgewähltes Gerät unterstützt diese Szene'}
                          onClick={() => void runAction(scene.action, scene.value)}
                        >
                          <span className="nl-scene-swatch" style={{ background: scene.swatch }} />
                          {scene.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            <section className="nl-list-panel" aria-label="Geräte">
              <div className="nl-list-toolbar">
                <div className="nl-search">
                  <Search size={15} />
                  <input
                    type="text"
                    className="n-input"
                    placeholder="Geräte durchsuchen (Name, Raum, Modell, IP …)"
                    data-testid="nl-search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <div className="nl-filter-row">
                  <button
                    type="button"
                    className={`nl-chip${providerFilter === 'all' ? ' active' : ''}`}
                    onClick={() => setProviderFilter('all')}
                  >
                    Alle <span>{devices.length}</span>
                  </button>
                  {PROVIDER_ORDER.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={`nl-chip${providerFilter === id ? ' active' : ''}`}
                      onClick={() => setProviderFilter(id)}
                    >
                      <span className="nl-dot" style={{ background: PROVIDER_META[id].color }} />
                      {PROVIDER_META[id].short} <span>{counts[id] || 0}</span>
                    </button>
                  ))}
                  <div className="n-grow" />
                  <button type="button" className="n-btn ghost sm" disabled={devices.length === 0} onClick={selectAllVisible}>
                    Alle auswählen
                  </button>
                  <button type="button" className="n-btn ghost sm" disabled={selectedList.length === 0} onClick={clearSelection}>
                    Auswahl leeren
                  </button>
                </div>
              </div>

              {scanError && (
                <div className="nl-banner err" role="alert">
                  <AlertTriangle size={15} /> {scanError}
                </div>
              )}

              {scanning && (
                <div className="nl-scanning" data-testid="nl-scanning">
                  <RefreshCw size={16} className="nl-spin" /> Geräte werden gesucht … (Govee LAN benötigt ca. 3 Sekunden)
                </div>
              )}

              {!scanning && devices.length === 0 && (
                <div className="n-empty nl-empty" data-testid="nl-empty">
                  <Lightbulb size={34} className="n-empty-icon" />
                  <h3>Noch keine Geräte gefunden</h3>
                  <p>
                    Starte die Suche – NeroLight fragt Govee LAN, Govee Cloud, WLED, Philips Hue und Home Assistant ab.
                    Zugangsdaten und Hosts legst du unter <strong>Quellen</strong> fest.
                  </p>
                  <div className="nl-btn-row center">
                    <button type="button" className="n-btn primary" onClick={() => void scan()}>
                      <RefreshCw size={15} /> Jetzt suchen
                    </button>
                    <button type="button" className="n-btn" onClick={() => changeTab('sources')}>
                      <Settings size={15} /> Quellen einrichten
                    </button>
                  </div>
                  {statuses.length > 0 && (
                    <ul className="nl-status-list">
                      {statuses.map((s) => (
                        <li key={s.provider}>
                          <ProviderBadge provider={s.provider} small /> <span>{s.message}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {devices.length > 0 && visibleDevices.length === 0 && (
                <div className="n-empty nl-empty">
                  <Search size={28} className="n-empty-icon" />
                  <h3>Keine Treffer</h3>
                  <p>Für die aktuelle Suche/Filterkombination gibt es keine Geräte.</p>
                </div>
              )}

              {visibleDevices.length > 0 && (
                <div className="nl-device-grid" data-testid="nl-device-list">
                  {visibleDevices.map((d) => (
                    <DeviceCard key={d.id} device={d} selected={selected.has(d.id)} onToggle={toggleSelect} />
                  ))}
                </div>
              )}

              {statuses.length > 0 && devices.length > 0 && (
                <div className="nl-source-status" data-testid="nl-source-status">
                  {statuses.map((s) => (
                    <div key={s.provider} className={`nl-status-item ${s.skipped ? 'skip' : s.ok ? 'ok' : 'err'}`}>
                      <ProviderBadge provider={s.provider} small />
                      <span className="nl-status-msg">{s.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'screen' && (
          <div className="nl-page">
            <section className="n-panel nl-panel">
              <div className="nl-panel-head">
                <h2>
                  <Monitor size={16} /> Bildschirm-Farbsync
                </h2>
                <span className={`n-badge ${screenRunning ? 'ok' : ''}`}>{screenRunning ? 'Aktiv' : 'Gestoppt'}</span>
              </div>
              <p className="nl-text">
                NeroLight liest die Durchschnitts- oder Dominanzfarbe deines Bildschirms und sendet sie an die
                ausgewählten farbfähigen Geräte. Die Farbwerte werden ausschließlich lokal auf diesem PC ermittelt und
                nur an die von dir ausgewählten Geräte bzw. Dienste gesendet.
              </p>
              <div className="nl-form-grid">
                <label className="nl-field">
                  <span>Bildschirm</span>
                  <div className="nl-inline">
                    <select
                      className="n-select"
                      value={screenDisplayId}
                      disabled={screenRunning || displaysLoading}
                      onChange={(e) => changeScreenDisplay(e.target.value)}
                    >
                      {displays.length === 0 && <option value="">– Bildschirme laden –</option>}
                      {displays.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.label}
                          {d.width && d.height ? ` (${d.width}×${d.height})` : ''}
                          {d.primary ? ' · Hauptbildschirm' : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="n-btn sm"
                      disabled={displaysLoading || screenRunning}
                      onClick={() => void loadDisplays()}
                    >
                      <RefreshCw size={13} className={displaysLoading ? 'nl-spin' : ''} /> Laden
                    </button>
                  </div>
                </label>
                <div className="nl-field">
                  <span>Modus</span>
                  <div className="nl-seg" role="group" aria-label="Farbmodus">
                    <button
                      type="button"
                      className={screenMode === 'average' ? 'active' : ''}
                      disabled={screenRunning}
                      onClick={() => changeScreenMode('average')}
                    >
                      Durchschnitt
                    </button>
                    <button
                      type="button"
                      className={screenMode === 'dominant' ? 'active' : ''}
                      disabled={screenRunning}
                      onClick={() => changeScreenMode('dominant')}
                    >
                      Dominante Farbe
                    </button>
                  </div>
                </div>
                <label className="nl-field">
                  <span>Intervall</span>
                  <select
                    className="n-select"
                    value={screenInterval}
                    disabled={screenRunning}
                    onChange={(e) => changeScreenInterval(Number(e.target.value))}
                  >
                    <option value={250}>250 ms (4× pro Sekunde)</option>
                    <option value={500}>500 ms (2× pro Sekunde)</option>
                    <option value={1000}>1 Sekunde</option>
                    <option value={2000}>2 Sekunden</option>
                  </select>
                </label>
                <div className="nl-field">
                  <span>Aktuelle Bildschirmfarbe</span>
                  <div className="nl-live-color">
                    <span className="nl-live-swatch" style={{ background: screenLive?.hex || '#1a1a1a' }} />
                    <div>
                      <strong className="nl-mono">{screenLive?.hex || '–'}</strong>
                      <div className="n-small n-muted">
                        {screenRunning
                          ? screenLive
                            ? `Letzte Probe ${new Date(screenLive.at).toLocaleTimeString('de-DE')}`
                            : 'Warte auf erste Probe …'
                          : 'Sync ist gestoppt'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="nl-screen-status">
                <span className="n-small n-muted">
                  Farbfähige ausgewählte Geräte:{' '}
                  <strong data-testid="nl-screen-targets">{targetIdsForAction(devices, selected, 'color').length}</strong>
                </span>
                {screenRunning ? (
                  <button type="button" className="n-btn danger" data-testid="nl-screen-toggle" onClick={stopScreenSync}>
                    <Square size={14} /> Sync stoppen
                  </button>
                ) : (
                  <button
                    type="button"
                    className="n-btn primary"
                    data-testid="nl-screen-toggle"
                    disabled={colorTargets === 0}
                    title={colorTargets === 0 ? 'Zuerst ein farbfähiges Gerät auswählen' : 'Bildschirm-Farbsync starten'}
                    onClick={() => void startScreenSync()}
                  >
                    <Play size={14} /> Sync starten
                  </button>
                )}
              </div>
              {colorTargets === 0 && (
                <p className="nl-hint">
                  Wähle im Reiter „Geräte“ mindestens ein farbfähiges Gerät (z. B. Govee, WLED, Hue Color oder Home Assistant) aus.
                </p>
              )}
              {screenError && (
                <div className="nl-banner err" role="status">
                  <AlertTriangle size={15} /> {screenError}
                </div>
              )}
              {screenBusyMsg && <div className="nl-banner err">{screenBusyMsg}</div>}
              <p className="nl-hint">
                Hinweis: Der Sync schaltet farbfähige Geräte ein und ändert nur dann die Farbe, wenn sich die Bildschirmfarbe
                sichtbar ändert. Bei Govee Cloud und langsamen Diensten kann das Intervall wegen der Ratenlimits länger dauern.
              </p>
            </section>
          </div>
        )}

        {tab === 'sources' && (
          <div className="nl-page" data-testid="nl-sources">
            <div className="nl-page-head">
              <div>
                <h2>Quellen &amp; Zugänge</h2>
                <p className="nl-hint">
                  Alle Zugangsdaten bleiben lokal in <code>%APPDATA%\NeroEcosystem\NeroLight\config.json</code> und werden
                  nur für die jeweilige Quelle verwendet.
                </p>
              </div>
              <div className="nl-btn-row">
                <button type="button" className="n-btn primary" data-testid="nl-save-settings" disabled={saving} onClick={() => void saveSettings()}>
                  <Save size={15} /> {saving ? 'Speichert …' : 'Speichern'}
                </button>
                <button type="button" className="n-btn" data-testid="nl-save-scan" disabled={saving || scanning} onClick={() => void saveAndScan()}>
                  <RefreshCw size={15} /> Speichern &amp; suchen
                </button>
              </div>
            </div>

            {settingsMsg && (
              <div className={`nl-banner ${settingsMsg.tone === 'ok' ? 'ok' : settingsMsg.tone === 'warn' ? 'warn' : 'err'}`} role="status" data-testid="nl-settings-msg">
                {settingsMsg.tone === 'ok' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />} {settingsMsg.msg}
              </div>
            )}

            <section className="n-panel nl-panel">
              <div className="nl-panel-head">
                <h2>
                  <ProviderBadge provider="govee-lan" /> Govee LAN
                </h2>
                <span className="n-badge ok">Lokal · kein Konto</span>
              </div>
              <p className="nl-text">
                Govee-Geräte mit aktivierter LAN-Steuerung werden automatisch per UDP gefunden (Ports 4001/4002/4003).
                Die frühere Govee-Desktop-Anwendung ist dafür <strong>nicht mehr nötig</strong>. Falls Multicast im Netz
                blockiert ist, trage die IP-Adresse manuell ein (eine pro Zeile).
              </p>
              <label className="nl-field">
                <span>Manuelle IP-Adressen (optional)</span>
                <textarea
                  className="n-textarea nl-mono"
                  rows={3}
                  placeholder={'192.168.1.101\n192.168.1.102'}
                  data-testid="nl-govee-lan-hosts"
                  value={draft.goveeLanHosts}
                  onChange={(e) => setDraft({ ...draft, goveeLanHosts: e.target.value })}
                />
              </label>
            </section>

            <section className="n-panel nl-panel">
              <div className="nl-panel-head">
                <h2>
                  <ProviderBadge provider="govee-cloud" /> Govee Cloud OpenAPI
                </h2>
                <span className="n-badge">Konto nötig</span>
              </div>
              <p className="nl-text">
                Für Govee-Geräte ohne LAN-Steuerung (z. B. viele Steckdosen, Lampen und Strips). Der API-Schlüssel wird
                im Govee-Entwicklerportal erzeugt. NeroLight erkennt Ein/Aus, Helligkeit, Farbe und Farbtemperatur
                automatisch aus den Gerätefähigkeiten und beachtet die Ratenlimits (ca. 0,5 s pro Gerät).
              </p>
              <div className="nl-inline">
                <label className="nl-field grow">
                  <span>Govee-API-Schlüssel</span>
                  <div className="nl-secret">
                    <input
                      type={showKey ? 'text' : 'password'}
                      className="n-input nl-mono"
                      placeholder="API-Key eintragen"
                      autoComplete="off"
                      spellCheck={false}
                      data-testid="nl-govee-key"
                      value={draft.goveeApiKey}
                      onChange={(e) => setDraft({ ...draft, goveeApiKey: e.target.value })}
                    />
                    <button
                      type="button"
                      className="n-btn icon sm"
                      title={showKey ? 'Schlüssel verbergen' : 'Schlüssel anzeigen'}
                      onClick={() => setShowKey((v) => !v)}
                    >
                      {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </label>
                <button
                  type="button"
                  className="n-btn sm"
                  onClick={() => host.openExternal('https://developer.govee.com/')}
                >
                  Entwicklerportal öffnen
                </button>
              </div>
            </section>

            <section className="n-panel nl-panel">
              <div className="nl-panel-head">
                <h2>
                  <ProviderBadge provider="wled" /> WLED
                </h2>
                <span className="n-badge ok">Lokal · JSON-API</span>
              </div>
              <p className="nl-text">
                WLED-Controller und LED-Streifen im lokalen Netzwerk. Hostname oder IP eintragen (optional mit Port,
                z. B. <code>192.168.1.50</code> oder <code>wled.local:8080</code>), eine Adresse pro Zeile.
                Farbe, Helligkeit, Ein/Aus und Weißton (als RGB-Näherung) werden unterstützt.
              </p>
              <label className="nl-field">
                <span>WLED-Hosts</span>
                <textarea
                  className="n-textarea nl-mono"
                  rows={3}
                  placeholder={'192.168.1.50\nwled-zimmer.local'}
                  data-testid="nl-wled-hosts"
                  value={draft.wledHosts}
                  onChange={(e) => setDraft({ ...draft, wledHosts: e.target.value })}
                />
              </label>
            </section>

            <section className="n-panel nl-panel">
              <div className="nl-panel-head">
                <h2>
                  <ProviderBadge provider="hue" /> Philips Hue Bridge
                </h2>
                <span className="n-badge ok">Lokal · Kopplungstaste</span>
              </div>
              <p className="nl-text">
                Kopplung: Bridge-Adresse eingeben (oder suchen), Kopplungstaste auf der Bridge drücken und dann sofort
                <strong> Koppeln</strong> klicken. Die Bridge-Adresse wird nach erfolgreicher Kopplung gespeichert.
              </p>
              <div className="nl-inline">
                <label className="nl-field grow">
                  <span>Bridge-Adresse</span>
                  <input
                    type="text"
                    className="n-input nl-mono"
                    placeholder="192.168.1.23"
                    data-testid="nl-hue-host"
                    value={hueHost}
                    onChange={(e) => setHueHost(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="n-btn sm"
                  data-testid="nl-hue-discover"
                  disabled={discovering}
                  onClick={() => void discoverHue()}
                >
                  <Wifi size={14} className={discovering ? 'nl-spin' : ''} /> {discovering ? 'Suche …' : 'Bridge suchen'}
                </button>
                <button
                  type="button"
                  className="n-btn primary sm"
                  data-testid="nl-hue-pair"
                  disabled={!!pairing || !hueHost.trim()}
                  onClick={() => void pairHue()}
                >
                  <Link2 size={14} /> {pairing ? 'Koppelt …' : 'Koppeln'}
                </button>
              </div>
              {discovered.length > 0 && (
                <div className="nl-chip-row">
                  <span className="n-small n-muted">Gefunden:</span>
                  {discovered.map((h) => (
                    <button key={h} type="button" className="nl-chip" onClick={() => setHueHost(h)}>
                      {h}
                    </button>
                  ))}
                </div>
              )}
              <div className="nl-bridge-list">
                {(config?.hueBridges || []).length === 0 && (
                  <span className="n-small n-muted">Noch keine Bridge gekoppelt.</span>
                )}
                {(config?.hueBridges || []).map((b) => (
                  <div key={b.host} className="nl-bridge-item">
                    <span className="nl-mono">{b.host}</span>
                    <span className={`n-badge ${b.username ? 'ok' : ''}`}>{b.username ? 'gekoppelt' : 'nicht gekoppelt'}</span>
                    <button
                      type="button"
                      className="n-btn ghost sm danger"
                      title="Bridge entfernen"
                      onClick={() => void removeHueBridge(b.host)}
                    >
                      <Trash2 size={13} /> Entfernen
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="n-panel nl-panel">
              <div className="nl-panel-head">
                <h2>
                  <ProviderBadge provider="homeassistant" /> Home Assistant
                </h2>
                <span className="n-badge ok">Alle HA-Lichter</span>
              </div>
              <p className="nl-text">
                Verbindet Home Assistant über die REST-API und übernimmt alle <code>light.*</code>-Entitäten – damit
                werden auch LIFX, Nanoleaf, Tuya, Shelly, Matter, Zigbee, ESPHome und viele weitere Hersteller
                unterstützt. Benötigt werden die HA-URL und ein langlebiges Zugriffstoken (Profil → Sicherheit →
                Langlebige Zugriffstoken).
              </p>
              <div className="nl-form-grid">
                <label className="nl-field">
                  <span>Home-Assistant-Adresse</span>
                  <input
                    type="text"
                    className="n-input nl-mono"
                    placeholder="http://homeassistant.local:8123"
                    data-testid="nl-ha-url"
                    value={draft.haUrl}
                    onChange={(e) => setDraft({ ...draft, haUrl: e.target.value })}
                  />
                </label>
                <label className="nl-field">
                  <span>Langlebiges Zugriffstoken</span>
                  <div className="nl-secret">
                    <input
                      type={showToken ? 'text' : 'password'}
                      className="n-input nl-mono"
                      placeholder="eyJhbGciOi…"
                      autoComplete="off"
                      spellCheck={false}
                      data-testid="nl-ha-token"
                      value={draft.haToken}
                      onChange={(e) => setDraft({ ...draft, haToken: e.target.value })}
                    />
                    <button
                      type="button"
                      className="n-btn icon sm"
                      title={showToken ? 'Token verbergen' : 'Token anzeigen'}
                      onClick={() => setShowToken((v) => !v)}
                    >
                      {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </label>
              </div>
            </section>
            <div className="nl-hint">
              Tipp: Nach dem Speichern oben rechts auf <strong>Geräte suchen</strong> wechseln bzw. „Speichern &amp; suchen“ nutzen.
            </div>
          </div>
        )}

        {tab === 'info' && (
          <div className="nl-page">
            <section className="n-panel nl-panel">
              <div className="nl-panel-head">
                <h2>
                  <Info size={16} /> Über NeroLight
                </h2>
                <span className="n-badge">v{info?.version || '1.0.0'}</span>
              </div>
              <p className="nl-text">
                NeroLight löst die frühere Govee-Lichtsteuerung ab und steuert Leuchten vieler Hersteller an einem Ort:
                Govee (LAN und Cloud), WLED, Philips Hue und Home Assistant. Mehrere Geräte lassen sich gleichzeitig
                auswählen und gemeinsam schalten, dimmen, einfärben oder über Szenen setzen. Zusätzlich kann die
                Bildschirmfarbe live auf die Leuchten übertragen werden.
              </p>
              <ul className="nl-info-list">
                <li>
                  <strong>Govee LAN:</strong> UDP-Suche und Steuerung ohne Konto; kein Govee Desktop erforderlich.
                  LAN-Steuerung in der Govee-App aktivieren.
                </li>
                <li>
                  <strong>Govee Cloud:</strong> offizielle OpenAPI mit API-Schlüssel; Geräte ohne LAN-Steuerung.
                </li>
                <li>
                  <strong>WLED:</strong> lokale JSON-API, inklusive Farbe, Helligkeit und Weißton-Näherung.
                </li>
                <li>
                  <strong>Philips Hue:</strong> lokale Bridge-API mit Kopplungstaste; Lichtgruppen werden als Raum angezeigt.
                </li>
                <li>
                  <strong>Home Assistant:</strong> alle Licht-Entitäten über die REST-API – so auch LIFX, Nanoleaf,
                  Tuya, Shelly, Matter, Zigbee und weitere.
                </li>
              </ul>
              <div className="nl-info-facts">
                <div>
                  <span className="n-small n-muted">App-ID</span>
                  <strong className="nl-mono">{info?.appId || 'app.nero.light'}</strong>
                </div>
                <div>
                  <span className="n-small n-muted">Plattform</span>
                  <strong className="nl-mono">{info?.platform || 'windows'}</strong>
                </div>
                <div>
                  <span className="n-small n-muted">Konfiguration</span>
                  <strong className="nl-mono">%APPDATA%\NeroEcosystem\NeroLight\config.json</strong>
                </div>
              </div>
              <p className="nl-hint">
                Datenschutz: Die Konfiguration (inkl. Zugangsdaten) bleibt lokal auf diesem PC. Netzwerkzugriffe gehen
                nur an die von dir hinterlegten Geräte/Dienste (LAN) bzw. an die Govee Cloud, wenn ein API-Schlüssel
                eingetragen ist. Es gibt keine Telemetrie und keine Konten bei Nero.
              </p>
            </section>
            <section className="n-panel nl-panel">
              <div className="nl-panel-head">
                <h2>
                  <Lightbulb size={16} /> Tipps
                </h2>
              </div>
              <ul className="nl-info-list">
                <li>Govee LAN-Geräte antworten nur im gleichen Netzwerk; bei mehreren Netzwerken/Repeatern ggf. IP manuell eintragen.</li>
                <li>Govee Cloud: maximal ca. 10 Befehle pro Sekunde insgesamt und ca. 2 pro Gerät – bei Mehrfachauswahl wartet NeroLight automatisch.</li>
                <li>WLED-Hosts ohne Protokoll angeben (Standard HTTP); HTTPS nur bei entsprechend konfiguriertem Controller.</li>
                <li>Hue: Nach dem Drücken der Kopplungstaste bleibt ca. 30 Sekunden Zeit für den Klick auf „Koppeln“.</li>
                <li>Home Assistant: Bei HTTPS mit selbstsigniertem Zertifikat ggf. die lokale HTTP-Adresse verwenden.</li>
                <li>Bildschirm-Sync funktioniert nur in der Windows-App (Electron); bei DRM-geschützten Inhalten kann die Aufnahme schwarz bleiben.</li>
              </ul>
            </section>
          </div>
        )}
      </main>

      <footer className="n-statusbar nl-statusbar">
        <span>
          {scanning ? 'Suche läuft …' : scannedAt ? `Letzte Suche: ${formattedScan} · ${devices.length} Gerät(e)` : 'Bereit'}
        </span>
        {screenRunning && (
          <>
            <span className="n-sep" />
            <span className="nl-status-live">
              <span className="nl-swatch" style={{ background: screenLive?.hex || '#333' }} /> Bildschirm-Sync aktiv
            </span>
          </>
        )}
        <span className="grow" />
        {config && (
          <span className="n-small n-muted">
            {config.goveeApiKey ? 'Govee Cloud aktiv' : 'Govee Cloud ohne Schlüssel'} · {config.hueBridges?.length || 0} Hue-Bridge(s)
          </span>
        )}
      </footer>

      {toast && (
        <div className="n-toasts" aria-live="polite">
          <div className={`n-toast ${toast.tone === 'ok' ? '' : toast.tone}`} data-testid="nl-toast">
            {toast.tone === 'ok' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            <span>{toast.msg}</span>
            <button type="button" className="nl-toast-close" aria-label="Hinweis schließen" onClick={() => setToast(null)}>
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      <AppearanceDialog open={appearanceOpen} onClose={() => setAppearanceOpen(false)} lang="de" />
    </div>
  );
}
