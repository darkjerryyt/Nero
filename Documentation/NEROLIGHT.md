# NeroLight 1.0.0 – Lichtsteuerung für viele Geräte

NeroLight ist die Lichtsteuerung des Nero Ecosystems und löst die frühere Govee-Lichtsteuerung
(GoveeLicht) ab. Es ist eine eigenständige Windows-App (Electron/React/TypeScript, App-ID
`app.nero.light`, Version 1.0.0) auf Basis der gemeinsamen Nero-Plattform (`createNeroApp`,
Designsystem, „Design & Hintergrund“-Dialog). Ein Android-APK gibt es nicht.

## Funktionen

- **Quellen:** Govee LAN, Govee Cloud OpenAPI, WLED, Philips Hue Bridge (lokal) und Home Assistant.
- **Geräte:** Suche über alle konfigurierten Quellen, Filter nach Quelle, Suche nach Name/Raum/
  Modell/IP, Zustandsanzeige (Ein/Aus, Helligkeit, Farbe, Weißton), Fähigkeits-Badges und
  ehrliche Anzeige nicht erreichbarer Geräte.
- **Mehrfachauswahl:** Geräte per Klick (oder „Alle auswählen“) auswählen und gemeinsam steuern:
  Ein/Aus, Helligkeit (0–100 %), Farbe (`#RRGGBB` oder Farbwähler), Weißton (Kelvin).
  Nicht unterstützte Aktionen werden übersprungen; die Auswahl wird gespeichert.
- **Szenen:** 12 eingebaute Szenen (Warmweiß, Neutralweiß, Tageslicht, Sonnenuntergang, Ozean,
  Wald, Lavendel, Rosé, Eisblau, Gold, Feuer, Beere); Szenen senden Farbtemperatur bzw. Farbe an
  alle ausgewählten Geräte, die die jeweilige Aktion unterstützen.
- **Bildschirm-Farbsync:** liest die Durchschnitts- oder Dominanzfarbe eines Bildschirms und sendet
  sie an die ausgewählten farbfähigen Geräte. Einstellbar sind Bildschirm, Modus, Intervall
  (250/500/1000/2000 ms) und die Farbgebung. Pro Gerät wird die zuletzt erfolgreich gesendete
  Farbe gemerkt: gesendet wird nur bei sichtbarer Farbänderung, an neu ausgewählte Geräte und
  erneut an Geräte, deren letzter Versand fehlschlug – auch bei ruhigem Bildschirm.

## Quellen im Detail

| Quelle | Erkennung | Steuerung | Voraussetzungen |
| --- | --- | --- | --- |
| **Govee LAN** | UDP-Scan an `239.255.255.250:4001`, Antworten auf Port `4002`; optional manuelle IPs (Antwort auf `devStatus`) | `turn`, `brightness`, `colorwc` an Port `4003` (jeweils doppelt im Abstand von 60 ms, da LAN-Geräte nicht bestätigen) | Govee-Gerät mit aktivierter LAN-Steuerung im gleichen Netz; **kein Konto, kein Govee Desktop** |
| **Govee Cloud** | `GET https://openapi.api.govee.com/router/api/v1/user/devices` mit `Govee-API-Key` | `POST …/device/control` mit `on_off/powerSwitch`, `range/brightness`, `color_setting/colorRgb`, `color_setting/colorTem`; Fähigkeiten und Temperaturbereich werden aus `capabilities` gelesen | API-Schlüssel aus dem Govee-Entwicklerportal; Ratenlimits ca. 120 ms global und 540 ms pro Gerät werden automatisch eingehalten |
| **WLED** | `GET /json/info` und `/json/state` je Host | `POST /json/state` mit `on`, `bri` (0–255) und `seg`-Farbe für alle vorhandenen Segmente; Weißton als RGB-Näherung (2000–6500 K) | Host oder IP (optional Port), Standard HTTP |
| **Philips Hue** | Bridge per SSDP (`M-SEARCH`, `hue-bridgeid`/`Philips Hue`) oder manuelle IP; `GET /api/<user>/lights` und `/groups` (Räume) | `PUT /api/<user>/lights/<id>/state` mit `on`, `bri` (1–254), `xy` (aus sRGB umgerechnet), `ct` (Mired, auf den Bridge-Bereich begrenzt) | Kopplung per Kopplungstaste: Bridge-Adresse suchen/eingeben, Taste drücken, „Koppeln“ (`POST /api`, `devicetype: nerolight#pc`) |
| **Home Assistant** | `GET <url>/api/states` mit Bearer-Token; alle `light.*`-Entitäten; Fähigkeiten aus `supported_color_modes` und Kelvin-/Mired-Grenzen | `POST /api/services/light/turn_on` bzw. `turn_off` mit `brightness_pct`, `rgb_color`, `color_temp_kelvin` | HA-URL und langlebiges Zugriffstoken; deckt darüber auch LIFX, Nanoleaf, Tuya, Shelly, Matter, Zigbee, ESPHome u. a. ab |

**Govee Desktop wird nicht mehr benötigt.** Die frühere App nutzte zusätzlich eine lokale
Govee-Desktop-Steuerung; NeroLight ersetzt das durch die native Govee-LAN-API und die offizielle
Cloud-OpenAPI. LIFX und Nanoleaf haben keine eigenen Direktprotokolle in NeroLight und werden über
Home Assistant eingebunden.

## Bedienung

1. Reiter **Quellen** öffnen und die gewünschten Zugänge eintragen (Govee-LAN-IPs optional,
   Govee-API-Schlüssel, WLED-Hosts, Hue-Bridge koppeln, Home-Assistant-URL und -Token).
2. **Speichern & suchen** (oder speichern und oben rechts **Geräte suchen**). Die Govee-LAN-Suche
   wartet ca. 2,5 Sekunden auf UDP-Antworten; die übrigen Quellen antworten direkt.
3. Im Reiter **Geräte** Geräte auswählen (Mehrfachauswahl) und die Steuerleiste nutzen:
   Ein/Aus, Helligkeit, Farbe, Weißton, Szenen. Der Status jeder Quelle wird unter der Liste
   angezeigt (gefunden, übersprungen ohne Zugang, Fehler mit Meldung).
4. Reiter **Bildschirm-Sync**: Bildschirm laden, Modus und Intervall wählen, „Sync starten“.
   Der Sync sendet nur an ausgewählte farbfähige Geräte und stoppt automatisch, wenn keines mehr
   ausgewählt ist. DRM-geschützte Inhalte können eine schwarze Aufnahme liefern.
5. Reiter **Info** zeigt Version, App-ID und Datenschutzhinweise.

## Daten und Datenschutz

- Konfiguration (inkl. Zugangsdaten, Hosts, Hue-Benutzer, ausgewählte Geräte, Bildschirm-Sync)
  liegt ausschließlich lokal in `%APPDATA%\NeroEcosystem\NeroLight\config.json`
  (atomar geschrieben; unter Windows schützt das Benutzerprofil die Datei, POSIX-Dateirechte werden
  dort nicht als ACL durchgesetzt).
- Die Oberfläche läuft mit strikter Content-Security-Policy (`connect-src 'self'`); alle
  Netzwerkzugriffe erfolgen im Electron-Hauptprozess über die IPC-Kanäle `nero:light:*`.
- HTTP-Helfer erlauben nur `http`/`https` ohne Zugangsdaten in der URL, begrenzen Antwortgrößen,
  Zeitüberschreitungen und Weiterleitungen. Bei einer Weiterleitung an einen anderen Ursprung
  (Schema, Host oder Port) werden Zugangsdaten-Header (`Authorization`, `Govee-API-Key`, `Cookie`
  u. a.) entfernt; Weiterleitungen auf andere Schemata werden abgelehnt. Zugangsdaten werden nie
  an Dritte gesendet, außer an den jeweils konfigurierten Dienst (Govee Cloud, Hue-Bridge, Home
  Assistant, WLED).
- Die Bildschirmfarbe wird nur während eines laufenden Syncs lokal aus einem verkleinerten
  Bildschirmbild (160×90) berechnet; es werden keine Bilder gespeichert oder übertragen.
- Keine Telemetrie, keine Nero-Konten.

## Technische Architektur

```
Apps/NeroLight/
├─ electron/
│  ├─ main.cjs                 createNeroApp({ appId: 'light', productName: 'NeroLight', setup })
│  ├─ ipc.cjs                  Kanäle nero:light:{info,config-get,config-set,scan,control,
│  │                           hue-discover,hue-pair,screen-sources,screen-sample}
│  ├─ nero-main.cjs/preload.cjs  aus Shared/electron synchronisiert
│  └─ lib/
│     ├─ http.cjs              HTTP-Helfer (http/https, Timeouts, Größenlimit, Weiterleitungen)
│     ├─ net.cjs               Host-/URL-Normalisierung
│     ├─ color.cjs             Hex/RGB/xy/Kelvin, BGRA-Farbanalyse (Durchschnitt/Dominanz)
│     ├─ config.cjs            Normalisierung, Laden, atomares Speichern
│     ├─ screen.cjs            Bildschirmquellen und Farbprobe (desktopCapturer)
│     └─ providers/            govee-lan.cjs, govee-cloud.cjs, wled.cjs, hue.cjs, homeassistant.cjs
├─ src/
│  ├─ core/                    types.ts, color.ts, light.ts, api.ts (gemeinsame Logik, testbar)
│  ├─ App.tsx                  Oberfläche (Geräte, Bildschirm-Sync, Quellen, Info)
│  ├─ styles.css               App-Styles auf Basis der Shared-Design-Tokens
│  └─ main.tsx                 Einstieg, initPlatform(), Theme
└─ tests/                      core.test.ts (24 Tests), ipc.test.ts (10 Tests)
```

- Geräte-IDs: `govee-lan:<device>` bzw. `govee-lan:ip:<ip>`, `govee-cloud:<device>`,
  `wled:<baseUrl>`, `hue:<baseUrl>:<lightId>`, `homeassistant:<entityId>`.
- Die Registry (`id → { device, meta }`) lebt nur im Hauptprozess; `meta` mit Zugangsdaten
  (z. B. Hue-Benutzer, HA-Token, SKU) wird nie an den Renderer zurückgegeben. Jeder Scan leert die
  Registry, damit keine veralteten Geräte steuerbar bleiben.
- Steuerung prüft ID, Aktion und Wert strikt, überspringt nicht unterstützte Aktionen, klemmt
  Kelvin auf den Gerätebereich und setzt bei Quellen ohne Zustandsrückmeldung (Govee LAN/Cloud)
  einen optimistischen Zustand.
- Govee Cloud serialisiert Aufrufe über eine Warteschlange mit Ratenlimits (global 120 ms, pro
  Gerät 540 ms). Die Farbanalyse nutzt 8 Stufen je Kanal (512 Farbklassen) für die Dominanzfarbe
  und einen Sampling-Schritt von `max(1, min(w,h)/120)`.
- Icons: `node Tools/make-icons.mjs` erzeugt `Apps/NeroLight/build/icon.ico` und `icon.png`
  (Motiv `light` in Warmgelb). `Tools/apps.json` führt NeroLight in der Liste `home`.

## Tests und Nachweise

- `cd Apps/NeroLight && npm run typecheck` – grün.
- `npm test` – **40/40** Tests: Farblogik, Geräte-Helfer, Konfigurationsnormalisierung,
  BGRA-Farbanalyse, Bildschirmquellen mit Attrappen, Govee-LAN-Befehlspakete (Scan, Ein/Aus,
  Helligkeit, Farbe, Weißton), Govee-Cloud-Parser inkl. Ratenlimit-Test sowie kompletter
  Scan-/Steuerungsablauf gegen lokalen HTTP-Testserver (API-Schlüssel-Header, Payloads,
  Fehlerbehandlung), Bildschirm-Sync-Zielauswahl (neue und fehlgeschlagene Ziele), WLED-/Hue-/
  Home-Assistant-Parser, HTTP-Redirect-Härtung (Header-Entfernung bei fremdem Ursprung) sowie
  IPC-Integrationstests gegen lokale Node-Testserver (WLED, Hue inkl. Kopplung, Home Assistant
  inkl. Tokenprüfung).
- `npm run build` – Vite-Build grün.
- `npm run dist:win` – erzeugt `Apps/NeroLight/release/NeroLight-Setup-1.0.0.exe` (NSIS, x64,
  unsigniert) und `release/win-unpacked/NeroLight.exe`.
- Verpackter Smoke-Test `Tests/smoke/nerolight-1.0-eval.js` – **56/56** Prüfungen (Oberfläche,
  Tabs, Quellenformulare, IPC lesend mit leerem Scan, Bildschirmquellen inkl. echter
  `screen-sample`-Farbprobe und Ablehnung einer unbekannten Display-ID). Der Test schreibt keine
  Konfiguration.
- Launcher 2.7.0: Typprüfung grün, **59/59** Vitest, verpackter Smoke **89/89** (17 Einträge im
  Update-Center, NeroLight-Eintrag mit Installer und Prüfsumme, PC-Erkennung). Update-Portal-Tests
  **10/10**.

### Installer

| Datei | Größe | SHA-256 |
| --- | --- | --- |
| `Releases/Windows/NeroLight-Setup-1.0.0.exe` | 101.997.192 Bytes | `fccb9d47cf0ff18ab75ad6cf0f8bda9589f1ed71aac3fb0c093a31899103d2e7` |
| `Releases/Windows/NeroLauncher-Setup-2.7.0.exe` | 102.134.653 Bytes | `7f2b9bb1d08e5eda74497b6d3183735584b72550417bebb361d33d6c6f4a337e` |

Beide sind unsigniert (Windows SmartScreen kann nachfragen); Prüfsummen stehen in
`Releases/SHA256SUMS.txt` (61 Einträge: 48 Windows-Installer, 13 Android-APKs).

### Grenzen und nicht Geprüfte Dinge

- **Keine realen Lichtgeräte getestet:** Es wurde keine Verbindung zu echten Govee-Geräten
  (LAN oder Cloud), WLED-Controllern, Hue-Bridges oder einer echten Home-Assistant-Instanz
  hergestellt. Die Provider sind über Parser-Unit-Tests und lokale Testserver (WLED, Hue, Home
  Assistant, Govee Cloud) geprüft; ein echter API-Aufruf bei Govee mit Schlüssel und ein
  Test mit einem echten Govee-LAN-Gerät fanden nicht statt.
- **Bildschirm-Farbsync:** Bildschirmquellen und eine echte Farbprobe (Durchschnitt, `#838C87`)
  wurden in der verpackten App geprüft; die Farbübertragung an echte Geräte wurde nicht
  durchgeführt. Bei DRM-geschützten Inhalten kann die Aufnahme schwarz bleiben.
- **UDP-Suche (Govee LAN, Hue SSDP):** nicht mit echten Geräten im Netz geprüft; manuelle IP-
  Eingabe und Kopplung per Bridge-Adresse sind als Alternative vorgesehen.
- **Keine Sichtprüfung:** Die Oberfläche wurde automatisiert (Build, Smoke-Test im Renderer)
  geprüft, aber nicht visuell durchgeklickt.
- **Nicht installiert:** Der NeroLight-Installer und der Launcher 2.7.0 wurden nicht auf dem
  System installiert oder deinstalliert; die reale Installation bleibt unverändert.
- **Veröffentlicht (29.12.2026):** Commit `a822a8d` nach `main` gepusht; GitHub-Release `updates`
  mit 31 Assets (17 aktuelle Pakete, 13 Vorgängerversionen, `updates.json`; 3,05 GiB) aktualisiert.
  `NeroLight-Setup-1.0.0.exe` und `NeroLauncher-Setup-2.7.0.exe` wurden hochgeladen; das nicht mehr
  referenzierte Alt-Asset `NeroLauncher-Setup-2.5.0.exe` wurde entfernt (Vorgängerversion des
  Launchers ist jetzt 2.6.0). Live anonym geprüft: Manifest bytegleich mit dem lokalen Stand (auch
  über die alte Freebuff-Adresse), Launcher-Parser liest 17 Apps mit 13 Vorgängerversionen, alle
  30 Paket-URLs erreichbar, beide neuen Installer vollständig geladen mit passender SHA-256.
