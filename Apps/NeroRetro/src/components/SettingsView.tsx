import { useState } from 'react';
import {
  Download,
  FolderOpen,
  Info,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { exportGamingJson, Notice, PageHead, Panel, Pill } from '@nero/gaming';
import { api } from '../core/api';
import type { RetroLibrary } from '../core/types';

export function SettingsView({
  library,
  root,
  onLibrary,
  notify,
}: {
  library: RetroLibrary | null;
  root: string;
  onLibrary: (lib: RetroLibrary) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const games = library?.games || [];
  const totalScreens = games.reduce((a, g) => a + g.screenshots.length, 0);
  const totalSaves = games.reduce((a, g) => a + g.saves.length, 0);

  async function reload() {
    setBusy(true);
    try {
      const r = await api.library();
      if (r.ok) {
        onLibrary(r.library);
        notify('ok', 'Bibliothek neu geladen.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function diagnostics() {
    try {
      const d = await api.diagnostics();
      exportGamingJson('neroretro-diagnose', d.diagnostics);
      notify('ok', 'Diagnose als JSON exportiert.');
    } catch (e) {
      notify('err', String((e as Error).message || e));
    }
  }

  return (
    <div className="retro-page">
      <PageHead
        kicker="Einstellungen & Sicherheit"
        title="NeroRetro einrichten"
        description="Transparenz über Speicherorte, Ausführungsregeln, Lizenzen und Grenzen."
        actions={(
          <>
            <button type="button" className="retro-btn" disabled={busy} onClick={() => void reload()}><RefreshCw size={15} /> Bibliothek neu laden</button>
            <button type="button" className="retro-btn" onClick={() => void diagnostics()}><Download size={15} /> Diagnose exportieren</button>
          </>
        )}
      />

      <div className="retro-grid-2">
        <Panel title="Speicherorte" hint="Originaldateien werden nie verändert">
          <dl className="retro-detect-dl">
            <dt>Datenordner</dt>
            <dd><code>{root || '%APPDATA%\\NeroEcosystem\\NeroRetro'}</code></dd>
            <dt>Bibliothek</dt>
            <dd><code>library.json</code> · Schema {library?.schema || '–'}</dd>
            <dt>Arbeitskopien</dt>
            <dd><code>games\&lt;id&gt;\files</code> (Originale bleiben am Ursprungsort)</dd>
            <dt>Virtuelle Maschinen</dt>
            <dd><code>vms\&lt;SpielId&gt;\&lt;ProfilId&gt;</code> (qcow2-Datenträger, Konfigurationen)</dd>
            <dt>Spielstände</dt>
            <dd><code>saves\&lt;SpielId&gt;\&lt;SicherungId&gt;</code></dd>
            <dt>Screenshots</dt>
            <dd><code>screenshots\&lt;SpielId&gt;</code></dd>
          </dl>
          <div className="retro-note-line">
            <FolderOpen size={13} /> Bibliothek: {games.length} Spiele · {totalSaves} Sicherungen · {totalScreens} Screenshots. Zum Öffnen der Unterordner die Schaltflächen auf der Spiel-Detailseite verwenden.
          </div>
        </Panel>

        <Panel title="Sicherheitsmodell" hint="Standardwerte">
          <ul className="retro-check-list">
            <li><ShieldCheck size={14} /> <span><strong>Originale schreibgeschützt:</strong> Import kopiert Dateien in den NeroRetro-Datenordner; das Entfernen aus der Bibliothek löscht Originale nie und Arbeitskopien nur nach ausdrücklicher Bestätigung.</span></li>
            <li><ShieldCheck size={14} /> <span><strong>Keine Admin-Rechte:</strong> NeroRetro ändert weder Registry noch Systemdateien. Windows-Kompatibilitätsebenen werden nur pro Prozess gesetzt.</span></li>
            <li><ShieldCheck size={14} /> <span><strong>Netzwerk pro VM:</strong> QEMU startet standardmäßig mit <code>-nic none</code>; Android deaktiviert WLAN/mobile Daten per <code>svc</code>, außer der Schalter „Netzwerk“ ist aktiv. Native Kompatibilität kann das Netzwerk nicht abschalten – dafür QEMU verwenden.</span></li>
            <li><ShieldCheck size={14} /> <span><strong>Gemeinsame Ordner:</strong> standardmäßig aus; in dieser Version wird kein Host-Ordner in Gäste freigegeben. Dateien werden über Spielstände/Arbeitskopien verwaltet.</span></li>
            <li><ShieldCheck size={14} /> <span><strong>Keine unbekannten Downloads:</strong> Emulator-Installationen nur über feste winget-IDs. Eigene Pfade werden als „nicht gegen Prüfsumme geprüft“ gekennzeichnet.</span></li>
            <li><TriangleAlert size={14} /> <span><strong>Keine Systemmedien:</strong> Windows-ISOs und Android-Systemabbilder werden weder geladen noch verteilt. Eigene, rechtmäßige Medien einbinden.</span></li>
          </ul>
        </Panel>
      </div>

      <Panel title="Plattform- und Funktionsumfang" hint="Ehrliche Statusübersicht">
        <div className="retro-table-wrap">
          <table className="retro-table">
            <thead>
              <tr><th>Plattform</th><th>Technik</th><th>Status in NeroRetro</th></tr>
            </thead>
            <tbody>
              <tr><td>MS-DOS</td><td>DOSBox Staging, DOSBox-X, 86Box, QEMU</td><td><Pill tone="ok">unterstützt</Pill> – Konfiguration und Startplan werden erzeugt; Emulator muss installiert sein.</td></tr>
              <tr><td>Windows 3.x / 95 / 98 / ME</td><td>86Box (Hardware-Emulation), QEMU mit eigener Windows-Installation, DOSBox-X</td><td><Pill tone="ok">unterstützt mit eigenen Medien</Pill> – Windows-Medien und Installation müssen selbst bereitgestellt werden.</td></tr>
              <tr><td>Windows XP / Vista / 7 / 8 / 10</td><td>Windows-Kompatibilität (Host) oder QEMU-VM</td><td><Pill tone="ok">unterstützt mit eigenen Medien</Pill> – Host-Kompatibilität ist nicht isoliert; QEMU braucht eigene ISO/VM-Installation.</td></tr>
              <tr><td>Android</td><td>Android-Emulator (AVD)</td><td><Pill tone="warn">abhängig von SDK/AVD</Pill> – funktioniert mit vorhandenen Systemabbildern; sehr alte Android-Versionen (2.x/4.x) benötigen passende alte Systemabbilder/Emulator-Versionen und sind nicht garantiert.</td></tr>
              <tr><td>Eingebettetes Emulatorfenster</td><td>–</td><td><Pill tone="warn">nicht verfügbar</Pill> – Emulatoren laufen in eigenen, von NeroRetro verwalteten Fenstern (Fokus, Größe, randloses Vollbild, Screenshot, Beenden).</td></tr>
              <tr><td>FPS-Anzeige, Bildfilter, V-Sync</td><td>–</td><td><Pill tone="warn">nicht verfügbar</Pill> – werden vom jeweiligen Emulator im Spiel gesteuert; NeroRetro täuscht keine Messung vor.</td></tr>
              <tr><td>Lautstärke</td><td>Android: adb-Medienstrom</td><td><Pill tone="warn">nur Android</Pill> – für DOSBox/86Box/QEMU-Audio gibt NeroRetro keinen Regler vor.</td></tr>
            </tbody>
          </table>
        </div>
        <Notice tone="info">
          <Info size={14} /> <strong>Testhinweis:</strong> Auf dem Entwicklungsrechner waren DOSBox Staging/X, 86Box und QEMU nicht installiert; diese Startwege sind durch Unit-Tests (Startpläne, Konfigurationserzeugung, Kommandos) abgesichert, aber nicht mit echten Spielen ausgeführt. Der Android-Emulator wurde erkannt, eine echte Spiel-APK stand nicht zur Verfügung. Der vollständige Testbericht steht in <code>Documentation/NERO-RETRO-TEST-REPORT.md</code>.
        </Notice>
      </Panel>
    </div>
  );
}
