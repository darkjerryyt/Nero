import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  Info,
  Plus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import { Notice, PageHead, Panel, Pill } from '@nero/gaming';
import { api, invoke } from '../core/api';
import { formatDate } from '../core/format';
import type { EmulatorsResponse } from '../core/types';

export function EmulatorsView({
  emulators,
  installState,
  onEmulators,
  notify,
}: {
  emulators: EmulatorsResponse | null;
  installState: { id: string; output: string; running: boolean } | null;
  onEmulators: (e: EmulatorsResponse) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [avdName, setAvdName] = useState('');
  const [avdImage, setAvdImage] = useState('');
  const [avdBusy, setAvdBusy] = useState(false);
  const [avdMsg, setAvdMsg] = useState('');
  const [pathBusy, setPathBusy] = useState('');

  const list = emulators?.emulators || [];
  const android = emulators?.android;
  const avds = android?.avds || [];
  const images = android?.systemImages || [];

  async function refresh(label = 'Emulator-Erkennung aktualisiert.') {
    setRefreshing(true);
    try {
      const res = await api.emulators();
      onEmulators(res);
      if (res.ok) notify('ok', label);
      else notify('err', res.error || 'Erkennung fehlgeschlagen.');
    } catch (e) {
      notify('err', String((e as Error).message || e));
    } finally {
      setRefreshing(false);
    }
  }

  async function choosePath(id: string) {
    setPathBusy(id);
    try {
      const kind = id === 'android-emulator' ? 'androidSdk' : 'emulator';
      const p = await api.pickPath(kind);
      if (!p.path) return;
      const res = await api.emulatorSetPath(id, p.path);
      if (res.ok === false && res.error) {
        notify('err', res.error);
        return;
      }
      onEmulators(res);
      const entry = res.emulators.find((e) => e.id === id);
      if (entry?.detected) notify('ok', `${entry.name} erkannt${entry.version ? ` (Version ${entry.version})` : ''}.`);
      else notify('err', `Pfad gesetzt, aber ${id} wurde dort nicht als startbarer Emulator erkannt.`);
    } catch (e) {
      notify('err', String((e as Error).message || e));
    } finally {
      setPathBusy('');
    }
  }

  async function resetPath(id: string) {
    setPathBusy(id);
    try {
      const res = await api.emulatorSetPath(id, '');
      onEmulators(res);
      notify('info', 'Eigener Pfad entfernt; automatische Erkennung aktiv.');
    } catch (e) {
      notify('err', String((e as Error).message || e));
    } finally {
      setPathBusy('');
    }
  }

  async function install(id: string) {
    try {
      const res = await api.emulatorInstall(id);
      onEmulators(res);
      if (res.ok) notify('ok', 'Installation abgeschlossen. Bitte Status unten prüfen.');
      else notify('err', res.error || res.result?.error || 'Installation fehlgeschlagen.');
    } catch (e) {
      notify('err', String((e as Error).message || e));
    }
  }

  async function createAvd() {
    if (!avdName.trim() || !avdImage) {
      notify('err', 'Bitte AVD-Namen und ein installiertes Systemabbild wählen.');
      return;
    }
    setAvdBusy(true);
    setAvdMsg('');
    try {
      const res = await api.avdCreate(avdName.trim(), avdImage);
      onEmulators(res);
      if (res.ok) {
        setAvdMsg(`AVD „${avdName.trim()}“ wurde angelegt.`);
        notify('ok', `AVD „${avdName.trim()}“ angelegt.`);
        setAvdName('');
      } else {
        setAvdMsg(res.error || 'AVD konnte nicht angelegt werden.');
        notify('err', res.error || 'AVD konnte nicht angelegt werden.');
      }
    } catch (e) {
      setAvdMsg(String((e as Error).message || e));
    } finally {
      setAvdBusy(false);
    }
  }

  async function openExternal(url: string) {
    if (!url) return;
    try {
      await invoke('nero:open-external', { url });
    } catch {
      /* ignore */
    }
  }

  const installing = installState && installState.running ? installState : null;

  return (
    <div className="retro-page">
      <PageHead
        kicker="Emulatorverwaltung"
        title="Emulatoren"
        description="Installierte Emulatoren erkennen, offizielle Pakete über winget installieren, eigene Pfade setzen und Android-Geräte (AVDs) verwalten. NeroRetro lädt keine unbekannten EXEs und keine Windows-/Android-Systemmedien."
        actions={(
          <button type="button" className="retro-btn" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw size={15} className={refreshing ? 'spin' : ''} /> {refreshing ? 'Prüfe …' : 'Erkennung aktualisieren'}
          </button>
        )}
      />

      <Notice tone="info">
        <Info size={14} /> Automatische Installationen laufen nur über <strong>winget</strong> mit festen Paket-IDs aus dem Katalog (Prüfsummenprüfung durch winget). Windows kann dabei eine UAC-Bestätigung anzeigen; NeroRetro fordert selbst keine Administratorrechte. Lizenzen: DOSBox Staging, DOSBox-X, 86Box und QEMU sind GPL; der Android-Emulator unterliegt der Android-SDK-Lizenz. {emulators?.detectedAt ? `Letzte Prüfung: ${formatDate(emulators.detectedAt)}.` : ''}
      </Notice>

      {installing && (
        <Panel
          title={`Installation läuft: ${installing.id}`}
          hint="winget-Ausgabe (live)"
          actions={<Pill tone="warn">läuft …</Pill>}
        >
          <pre className="retro-log-pre">{installing.output || 'Warte auf winget …'}</pre>
        </Panel>
      )}

      <div className="retro-emu-cards">
        {list.map((e) => (
          <Panel
            key={e.id}
            className="retro-emu-card"
            title={(
              <span className="retro-emu-card-title">
                {e.id === 'android-emulator' ? <Smartphone size={17} /> : <Cpu size={17} />}
                {e.name}
                {e.detected ? <Pill tone="ok"><CheckCircle2 size={11} /> erkannt</Pill> : <Pill tone="warn"><AlertTriangle size={11} /> nicht gefunden</Pill>}
              </span>
            )}
            hint={e.kindLabel}
            actions={e.homepage ? (
              <button type="button" className="retro-btn ghost sm" onClick={() => void openExternal(e.homepage)} title="Offizielle Webseite öffnen">
                <ExternalLink size={13} /> Webseite
              </button>
            ) : undefined}
          >
            <p className="retro-emu-desc">{e.description}</p>
            <div className="retro-emu-facts">
              <span><strong>Lizenz:</strong> {e.license}</span>
              {e.wingetId && <span><strong>winget:</strong> <code>{e.wingetId}</code></span>}
              {e.detected && <span><strong>Version:</strong> {e.version || 'nicht ermittelbar'}</span>}
              {e.detected && <span><strong>Quelle:</strong> {e.source === 'configured' ? 'eigener Pfad' : 'automatische Erkennung'}</span>}
              {e.detected && <span className="retro-break"><strong>Pfad:</strong> <code>{e.exePath}</code></span>}
              {e.id === 'android-emulator' && android?.sdkPath && <span className="retro-break"><strong>SDK:</strong> <code>{android.sdkPath}</code>{android.adbPath ? ' · ADB vorhanden' : ' · ADB fehlt'}</span>}
              <span className="retro-break"><strong>Einrichtung:</strong> {e.setupNote}</span>
              {e.configured && <span className="retro-break"><strong>Hinweis:</strong> Eigener Pfad wurde vom Nutzer gewählt und nicht gegen eine offizielle Prüfsumme geprüft.</span>}
              {!e.detected && e.missingReason && <span className="retro-break"><strong>Status:</strong> {e.missingReason}</span>}
              {e.detected && e.id === 'qemu' && e.extra && !e.extra.img && <span className="retro-break"><strong>Fehlt:</strong> {e.missingReason}</span>}
              {e.detected && e.id === 'android-emulator' && !android?.adbPath && <span className="retro-break"><strong>Fehlt:</strong> platform-tools (adb.exe) – für APK-Installation nötig.</span>}
            </div>
            <div className="retro-emu-actions">
              {e.installable && !e.detected && (
                <button type="button" className="retro-btn primary sm" disabled={!!installing || !e.wingetId} onClick={() => void install(e.id)} title={`winget install --id ${e.wingetId}`}>
                  <Download size={14} /> {installing?.id === e.id ? 'Installation läuft …' : 'Über winget installieren'}
                </button>
              )}
              {e.installable && (
                <button type="button" className="retro-btn sm" disabled={pathBusy === e.id} onClick={() => void choosePath(e.id)} title="Vorhandene Installation auswählen">
                  <FolderOpen size={14} /> {e.id === 'android-emulator' ? 'SDK-Ordner wählen …' : 'Pfad wählen …'}
                </button>
              )}
              {e.configured && (
                <button type="button" className="retro-btn ghost sm" disabled={pathBusy === e.id} onClick={() => void resetPath(e.id)}>
                  <RotateCcw size={13} /> Pfad zurücksetzen
                </button>
              )}
            </div>
          </Panel>
        ))}
        {list.length === 0 && <Panel title="Emulatoren"><div className="retro-hint-text">Keine Erkennungsdaten. Bitte „Erkennung aktualisieren“ drücken.</div></Panel>}
      </div>

      <Panel title="Windows-Kompatibilität (Host)" hint="Kompatibilitätsschicht – keine Installation nötig">
        <div className="retro-emu-facts">
          <span>Für Windows-XP-bis-Windows-10-Spiele, die direkt auf dem Host laufen können. Läuft in einer Arbeitskopie unter NeroRetro; Kompatibilitätsebenen werden pro Prozess gesetzt (z. B. <code>__COMPAT_LAYER=WINXPSP3</code>), Registry und Systemdateien werden nicht verändert.</span>
          <span><strong>Grenzen:</strong> Keine Isolation, Netzwerk nicht abschaltbar, alte Kopierschutztreiber laufen meist nicht. Für Isolation ein QEMU-Profil verwenden.</span>
        </div>
      </Panel>

      <Panel
        title="Android-Geräte (AVDs)"
        hint={android?.emulatorPath ? `Emulator: ${android.emulatorPath}` : 'Android-Emulator nicht erkannt'}
        actions={<Pill tone={avds.length ? 'ok' : 'warn'}>{avds.length} AVD{avds.length === 1 ? '' : 's'}</Pill>}
      >
        {avds.length === 0 ? (
          <Notice tone="warn">
            Keine Android Virtual Devices gefunden. Ein AVD braucht ein installiertes Android-Systemabbild (Android SDK). NeroRetro akzeptiert keine SDK-Lizenzen automatisch; Systemabbilder werden nicht mitgeliefert.
          </Notice>
        ) : (
          <div className="retro-table-wrap">
            <table className="retro-table">
              <thead>
                <tr><th>Name</th><th>Android-API</th><th>ABI</th><th>Variante</th><th>Auflösung</th><th>DPI</th></tr>
              </thead>
              <tbody>
                {avds.map((a) => (
                  <tr key={a.name}>
                    <td><strong>{a.name}</strong></td>
                    <td>{a.apiLevel ?? 'unbekannt'}{a.apiLevel && a.apiLevel < 21 ? ' (alt)' : ''}</td>
                    <td>{a.abi || 'unbekannt'}</td>
                    <td>{a.variant || 'unbekannt'}</td>
                    <td>{a.resolution || '–'}</td>
                    <td>{a.dpi ?? '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="retro-avd-create">
          <strong><Plus size={14} /> Neues AVD anlegen</strong>
          {images.length === 0 ? (
            <div className="retro-hint-text">
              Keine installierten Systemabbilder gefunden ({android?.sdkPath || 'Android SDK nicht gefunden'}). Systemabbilder müssen über die Android-SDK-Werkzeuge (sdkmanager/Android Studio) unter Beachtung der Android-SDK-Lizenz installiert werden. Ältere Android-Versionen (z. B. 2.x/4.x) erfordern passende alte Systemabbilder bzw. eine kompatible Emulator-Version.
            </div>
          ) : (
            <>
              <div className="retro-field-row">
                <label className="retro-field">
                  <span>Name</span>
                  <input value={avdName} onChange={(e) => setAvdName(e.target.value.replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 40))} placeholder="z. B. retro_xp_android44" />
                </label>
                <label className="retro-field">
                  <span>Systemabbild (installiert)</span>
                  <select value={avdImage} onChange={(e) => setAvdImage(e.target.value)}>
                    <option value="">– wählen –</option>
                    {images.map((img) => (
                      <option key={img.id} value={img.id}>{img.id} (API {img.apiLevel ?? '?'}, {img.abi})</option>
                    ))}
                  </select>
                </label>
                <button type="button" className="retro-btn sm" disabled={avdBusy || !!installing} onClick={() => void createAvd()}>
                  {avdBusy ? 'Lege an …' : 'AVD anlegen'}
                </button>
              </div>
              {avdMsg && <Notice tone={avdMsg.includes('angelegt') ? 'ok' : 'warn'}>{avdMsg}</Notice>}
              <div className="retro-hint-text"><Terminal size={12} /> Verwendet <code>avdmanager create avd</code> mit dem gewählten installierten Systemabbild; vorhandene AVDs werden nicht verändert.</div>
            </>
          )}
        </div>
        <div className="retro-hint-text">
          <X size={12} /> Hinweis: Das im System vorhandene AVD <code>neroprint_api30</code> bleibt unverändert. NeroRetro löscht keine AVDs; Snapshots werden in der Spielstandverwaltung der laufenden Sitzung gespeichert/geladen.
        </div>
      </Panel>
    </div>
  );
}
