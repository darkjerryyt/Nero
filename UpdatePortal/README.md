# Nero Update Portal

> **Aktive Update-Quelle ist seit 29.12.2026 GitHub Releases** (`https://github.com/darkjerryyt/Nero/releases/tag/updates`),
> Manifest `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json` mit 16 aktuellen Paketen und
> 13 Vorgängerversionen (2,96 GiB). Der Launcher 2.6.0 hat diese Adresse voreingestellt. Diese Freebuff-Seite
> (Worker + R2) bleibt wegen des 2-GB-Speicherlimits des Freebuff-Kontos pausiert (HTTP 429) und ist nur noch
> Nachweis/Archiv; ihre 15 alten Pakete sind nicht erreichbar. Zum Veröffentlichen siehe „Veröffentlichen auf GitHub Releases“.

> **Weiterleitung der alten Freebuff-Adresse vorbereitet, aber blockiert (29.12.2026):** `redirect/worker.js`
> leitet `/updates.json`, `/files/<datei>`, `/` und `/admin` per 302 auf GitHub Releases um und bietet
> `POST /api/admin/purge` (Bearer `PORTAL_TOKEN`) zum Leeren des alten R2-Buckets. Lokal getestet, 3 Tests in
> `tests/redirect.test.mjs`. So würden Launcher 2.2.0–2.5.0 ihr Update ohne Neuinstallation über die alte Adresse
> erhalten. `sites deploy` mit `redirect/deploy.json` lehnt Freebuff derzeit mit `sites_usage_limit` ab
> (R2 2.056.010.866 > 2.000.000.000 Bytes; Preview-Testdaten ~204 MB).
>
> Ablauf, sobald der Speicher unter dem Limit ist (z. B. Freebuff-Support löscht die ~204 MB Preview-Testdaten
> oder ein kurzes Upgrade):
> 1. Redirect-Worker mit `redirect/deploy.json` deployen und veröffentlichen (Bindung `FILES` und Secret
>    `PORTAL_TOKEN` bleiben bestehen).
> 2. `POST https://nero-update-portal-64gh6w.freebuff.site/api/admin/purge` mit
>    `Authorization: Bearer <PORTAL_TOKEN>` aufrufen; löscht alle Objekte im alten R2-Bucket (Pakete, Teile,
>    `portal.json`), damit das Konto dauerhaft unter dem Limit bleibt. Bei Upgrade danach herabstufen.
> 3. Prüfen: `GET /updates.json` liefert 302 auf GitHub, R2-Belegung nahe 0.
>
> Die Site zu löschen ist **kein** Weg für die Weiterleitung: URL, Environments und Bindungen gehen verloren.

Ursprünglich gehostete Update-Quelle für den Nero Launcher (Freebuff Sites, Cloudflare Worker + R2).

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
node --test NeroEcosystem/UpdatePortal/tests/worker.test.mjs
```

Die 8 Tests nutzen einen In-Memory-R2-Speicher und prüfen Manifest, Upload, Download, Prüfsummen,
Token-Schutz, Vorgängerversion, `keepPrevious:false` (Ersetzen ohne Vorgängerversion), Rollback-Tausch,
Aufräumen und die Kompatibilität mit `Apps/NeroLauncher/electron/discovery.cjs`.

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
Freebuff-Standardadresse automatisch durch die GitHub-Adresse; Launcher 2.2.0–2.5.0 müssen die Quelle im
Update-Center einmal umstellen.

**Live-Prüfung am 29.12.2026 (alles bestanden):** Manifest anonym per HTTPS abrufbar (HTTP 200, Redirect
auf `release-assets.githubusercontent.com`, HTTPS); `parseUpdateManifest` liest 16 Apps mit 13
Vorgängerversionen; alle 29 Paket-URLs liefern HTTP 200/206 mit passender Gesamtgröße; alle 29 Pakete
(3.178.068.207 Bytes = 2,96 GiB) vollständig heruntergeladen, SHA-256 stimmt mit dem Manifest überein;
die API-Digests aller 30 Assets (29 Pakete + `updates.json`) stimmen; der Manifest-Download ist identisch
mit `Releases/github/updates.json`. Release-Seite und Repository sind anonym erreichbar (HTTP 200).

## Veröffentlichen (Sites, archiviert)

Deploy-Manifest: `NeroEcosystem/UpdatePortal/deploy.json` (Worker `worker.js`, Assets `public/`).
Environments: `preview` (eigenes R2-Bucket) und `production` (eigenes R2-Bucket), daher müssen
Updates für die Produktionsseite dort erneut hochgeladen werden.

| Environment | Status | URL |
| --- | --- | --- |
| Preview | vorübergehend nicht veröffentlicht (Speicherlimit); R2 `FILES` + Secret `PORTAL_TOKEN` eingerichtet; R2-Bucket enthält noch Testdaten (~204 MB) | `https://nero-update-portal-64gh6w-preview.freebuff.site` |
| Production | vorübergehend pausiert (HTTP 429): Freebuff-Konto über dem 2-GB-Objektspeicherlimit; gespeichert sind 15 Pakete: NeroLauncher 2.2.0 (Vorgänger 2.1.0), NeroControl 1.1.0, sechs Gaming-Programme 1.0.0, NeroText/NeroTabelle 2.0.3, NeroNotizen 2.0.0, NeroSlides 2.0.3, NeroEdit 1.0.0, NeroCut 0.3.1, NeroPrint 1.1.0; Worker-Stand ohne NeroRetro und ohne `keepPrevious:false` | `https://nero-update-portal-64gh6w.freebuff.site` |

Site-ID: `1c6e45d4-2bfb-47c3-968a-f6ac7d310a31` (siehe `site.json`).

## Speicherlimit und geplanter Upload (Stand 28.12.2026)

Das Freebuff-Konto darf 2.000.000.000 Bytes R2-Objektspeicher nutzen; belegt sind 2.056.010.866 Bytes
(Production 1.852.002.585; Preview-Testdaten als Differenz 204.008.281; Paketsummen, `portal.json` nicht mitgerechnet). Deshalb sind alle Sites des Kontos pausiert
(HTTP 429 "hosting allowance"); auch Admin-API und die Storage-Ansicht sind gesperrt. Unveröffentlichen
löscht keine Daten. Zum Fortsetzen muss der Kontospeicher unter das Limit (z. B. Tarif-Upgrade mit
5x-Limit oder Bereinigung durch Freebuff). Danach in dieser Reihenfolge:

1. Worker + `public/` (NeroRetro in `APPS`, `keepPrevious:false`) nach Preview und Production deployen.
2. NeroRetro 1.0.0 und die zwölf aktualisierten Programme mit `keepPrevious:false` hochladen (ersetzt die
   alten Versionen ohne Vorgängerversion; **die zwölf Programme verlieren damit ihren Cloud-Rollback**, nur
   der Launcher behält 2.5.0 als Vorgänger).
3. Launcher 2.6.0 mit `keepPrevious:false` hochladen, danach Launcher 2.5.0 mit Vorgängerversion hochladen,
   danach `POST /api/admin/rollback {appId:"nerolauncher"}` → aktuell 2.6.0, Vorgänger 2.5.0.
4. Preview-Testdaten entfernen (Preview kurz veröffentlichen, Einträge per Admin-API entfernen), damit das
   Konto unter 2 GB bleibt.

Geplante Endbelegung: 1.954.141.072 Bytes (45,86 MB Reserve); während eines Uploads höchstens
~1,954 GB (102-MB-Puffer).
