# Nero Update Portal

> **Aktive Update-Quelle ist seit 29.12.2026 GitHub Releases** (`https://github.com/darkjerryyt/Nero/releases/tag/updates`),
> Manifest `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json` mit 16 aktuellen Paketen und
> 13 Vorgängerversionen (2,96 GiB). Der Launcher 2.6.0 hat diese Adresse voreingestellt. Zum Veröffentlichen siehe
> „Veröffentlichen auf GitHub Releases“.

> **Alte Freebuff-Adresse leitet seit 29.12.2026 auf GitHub um (live):** Die frühere Freebuff-Site mit R2-Speicher
> (Site `1c6e45d4-2bfb-47c3-968a-f6ac7d310a31`, 15 Pakete, 2,05 GB) wurde am 29.12.2026 gelöscht, weil das
> Freebuff-Speicherlimit das Konto und alle Seiten pausiert hatte (HTTP 429). Die neue Freebuff-Site
> `0b2995c7-c75b-430a-bc9f-e1403c2152a5` („Nero Update Portal“) hat keine Speicherbindung und läuft unter der alten
> Production-Adresse `https://nero-update-portal-64gh6w.freebuff.site` mit `redirect/worker.js`. Der Worker leitet
> `/updates.json`, `/files/<datei>`, `/` und `/admin` per 302 auf GitHub Releases um (nur `GET`/`HEAD`; andere
> Methoden 405, unbekannte Pfade 404). Damit erhalten auch Launcher 2.2.0–2.5.0 ihr Update ohne Neuinstallation.
> Freebuff-R2-Belegung seitdem: 0 Bytes; die übrigen Freebuff-Seiten des Kontos sind wieder erreichbar.

> **Live-Prüfung (29.12.2026):** `GET /updates.json` → 302 auf das GitHub-Manifest; Manifest über die alte Adresse
> gelesen (16 Apps); `NeroLauncher-Setup-2.6.0.exe` über `/files/...` geladen (HTTP 200, 102.133.924 Bytes, SHA-256
> stimmt mit dem Manifest); `/files/NeroCut-0.3.1-win-x64.exe` → 302; `/` und `/admin` → 302 auf die Release-Seite;
> `/files/schlecht.txt` und `/foo` → 404. Tests: `tests/redirect.test.mjs` (2) und `tests/worker.test.mjs` (8),
> zusammen 10/10.

## Früherer Portal-Worker (Archiv)

Ursprünglich gehostete Update-Quelle für den Nero Launcher (Freebuff Sites, Cloudflare Worker + R2). Der folgende
Portal-Worker (`worker.js`, `deploy.json`) ist nicht mehr deployed; seine Beschreibung bleibt als Nachweis erhalten.
Die Angaben zu Token, R2 und Admin-API gelten nur für diesen archivierten Worker; die aktive Site hat weder
R2-Bindung noch Secret noch Token. Die lokale Datei `.portal-token` gehört zum alten Portal und wird von der
aktiven Site nicht verwendet:

- Öffentliche Seite: `/` mit allen Programmen und veröffentlichten Updates.
- Admin-Seite: `/admin` – Token eingeben, Programm/Version wählen, Installer hochladen; veröffentlichte Updates
  zeigen ihre Vorgängerversion und bieten „Zurück auf vX“ (Rollback).
- Launcher-Quelle: `https://<domain>/updates.json` (Format schema 1, wie im Update-Center). Bis Launcher 2.5.0 war die Production-Adresse voreingestellt; ab 2.6.0 ist es das GitHub-Manifest.
- Hinweis auf der öffentlichen Seite: Installer sind unsigniert; SmartScreen/Defender-Hinweis und SHA-256-Prüfung werden erklärt.
- Pro Programm bleibt standardmäßig **eine Vorgängerversion** erhalten (Rollback). Das Manifest führt sie als `previous`
  mit Version, Datei, Größe, SHA-256, Notizen und URL. Ein weiterer Upload ersetzt die älteste Version;
  „Entfernen“ löscht aktuelle und Vorgängerversion samt Teilen. Der Commit akzeptiert optional
  `keepPrevious:false`: Dann ersetzt die neue Version die bisherige ohne Vorgängerversion und löscht deren
  Teile (für knappen Speicher); **der Cloud-Rollback für dieses Programm entfällt damit**.
- Admin-API: `POST /api/admin/rollback {appId}` tauscht aktuelle und vorherige Version.
- Installer werden in Teilen (40 MB) nach R2 geladen und beim Download wieder zusammengesetzt.
  Die SHA-256-Prüfsumme berechnet der Browser und speichert sie im Manifest; der Launcher prüft sie
  vor jeder Installation. Der Server prüft beim Veröffentlichen Größe und MZ-Header und räumt
  abgebrochene Uploads nach 24 Stunden auf.
- Admin-API ist mit `Authorization: Bearer <PORTAL_TOKEN>` geschützt. Das Token liegt lokal in
  `.portal-token` und ist in `.gitignore`; es wird nie ins Git oder in die Seite geschrieben.

## Lokal testen

```bash
node --test NeroEcosystem/UpdatePortal/tests/redirect.test.mjs NeroEcosystem/UpdatePortal/tests/worker.test.mjs
```

Die 2 Redirect-Tests prüfen die Weiterleitung (Manifest, Dateien, kodierte Dateinamen, Seiten, Fehlerfälle,
Methoden, Launcher-Kompatibilität). Die 8 Portal-Tests nutzen einen In-Memory-R2-Speicher und prüfen den
archivierten Worker (Manifest, Upload, Download, Prüfsummen, Token-Schutz, Vorgängerversion, `keepPrevious:false`,
Rollback-Tausch, Aufräumen und Kompatibilität mit `Apps/NeroLauncher/electron/discovery.cjs`).

## Veröffentlichen auf GitHub Releases

Release-Tag: `updates` im Repository `darkjerryyt/Nero` (öffentlich). Die URLs bleiben fest:
`https://github.com/darkjerryyt/Nero/releases/download/updates/<Datei>` und `.../updates.json`.

```bash
node NeroEcosystem/Tools/publish-github-release.mjs --build    # erzeugt Releases/github/updates.json
# Manifest + Code committen und nach main pushen
export GH_TOKEN=...   # oder Git-Credential-Manager für github.com; Token wird nie ausgegeben
node NeroEcosystem/Tools/publish-github-release.mjs --publish  # lädt fehlende/geänderte Assets hoch, Manifest zuletzt
# nur falls das Repository wieder privat ist: --publish --make-public (stellt es ausdrücklich öffentlich)
```

Das Skript liest Versionen und Dateinamen aus `Apps/NeroLauncher/electron/apps.cjs`, Notizen aus
`release-notes.cjs` und Prüfsummen aus `Releases/SHA256SUMS.txt`; Vorgängerversionen stehen in `PREVIOUS`.
Es prüft jede Datei vor dem Upload (Größe, SHA-256, Eintrag in `SHA256SUMS.txt`), legt den Release-Tag
`updates` an und vergleicht vorhandene Assets (Digest/Größe). Ein privates Repository wird nur mit dem
ausdrücklichen Schalter `--make-public` öffentlich gestellt; sonst bricht das Skript ab. Ersetzte Assets
werden zuerst vollständig unter temporärem Namen hochgeladen, dann wird das alte Asset gelöscht und das
neue umbenannt – die laufende Datei fehlt also nie während des Uploads. Nach dem Upload wird jedes Asset
per API auf Name, Status `uploaded` und Größe geprüft. Der Launcher 2.6.0 ersetzt eine gespeicherte alte
Freebuff-Standardadresse automatisch durch die GitHub-Adresse; Launcher 2.2.0–2.5.0 nutzten die frühere
Freebuff-Adresse, die seit 29.12.2026 auf GitHub umgeleitet wird und weiter funktioniert.

**Live-Prüfung am 29.12.2026 (alles bestanden):** Manifest anonym per HTTPS abrufbar (HTTP 200, Redirect
auf `release-assets.githubusercontent.com`, HTTPS); `parseUpdateManifest` liest 16 Apps mit 13
Vorgängerversionen; alle 29 Paket-URLs liefern HTTP 200/206 mit passender Gesamtgröße; alle 29 Pakete
(3.178.068.207 Bytes = 2,96 GiB) vollständig heruntergeladen, SHA-256 stimmt mit dem Manifest überein;
die API-Digests aller 30 Assets (29 Pakete + `updates.json`) stimmen; der Manifest-Download ist identisch
mit `Releases/github/updates.json`. Release-Seite und Repository sind anonym erreichbar (HTTP 200).

## Freebuff-Sites (Weiterleitung, Stand 29.12.2026)

Deploy-Manifest: `NeroEcosystem/UpdatePortal/redirect/deploy.json` (nur Worker `redirect/worker.js`, keine
Speicherbindung, kein Secret). Die alte Site `1c6e45d4-2bfb-47c3-968a-f6ac7d310a31` (Portal-Worker + R2 in Preview
und Production, zusammen 2.056.010.866 Bytes) wurde am 29.12.2026 gelöscht; damit waren 15 alte Pakete und
~204 MB Preview-Testdaten weg. Die Pakete und Vorgängerversionen liegen auf GitHub Releases.

| Environment | Status | URL |
| --- | --- | --- |
| Preview | veröffentlicht, Redirect-Worker | `https://nero-update-portal-tmnabv-preview.freebuff.site` |
| Production | veröffentlicht, Redirect-Worker, Freebuff-Adresse `nero-update-portal-64gh6w` | `https://nero-update-portal-64gh6w.freebuff.site` (Generated: `https://nero-update-portal-tmnabv.freebuff.site`) |

Site-ID: `0b2995c7-c75b-430a-bc9f-e1403c2152a5` (siehe `site.json`).

## Geschichte: Speicherlimit (28./29.12.2026)

Das Freebuff-Konto durfte 2.000.000.000 Bytes R2-Objektspeicher nutzen; belegt waren 2.056.010.866 Bytes
(Production 1.852.002.585; Preview-Testdaten 204.008.281). Deshalb waren alle Sites des Kontos pausiert
(HTTP 429). Nach dem Löschen der alten Site fiel die Belegung auf 0 Bytes; das Konto ist wieder aktiv
(`quota.state = active`). Die frühere geplante schlanke Portal-Veröffentlichung wurde nicht ausgeführt, weil
GitHub Releases alle Pakete inklusive Rollback ohne dieses Limit bereitstellt.
