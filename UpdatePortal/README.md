# Nero Update Portal

Gehostete Update-Quelle für den Nero Launcher (Freebuff Sites, Cloudflare Worker + R2).

- Öffentliche Seite: `/` mit allen Programmen und veröffentlichten Updates.
- Admin-Seite: `/admin` – Token eingeben, Programm/Version wählen, Installer hochladen; veröffentlichte Updates
  zeigen ihre Vorgängerversion und bieten „Zurück auf vX“ (Rollback).
- Launcher-Quelle: `https://<domain>/updates.json` (Format schema 1, wie im Update-Center).
- Pro Programm bleibt **eine Vorgängerversion** erhalten (Rollback). Das Manifest führt sie als `previous`
  mit Version, Datei, Größe, SHA-256, Notizen und URL. Ein weiterer Upload ersetzt die älteste Version;
  „Entfernen“ löscht aktuelle und Vorgängerversion samt Teilen.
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

Die 7 Tests nutzen einen In-Memory-R2-Speicher und prüfen Manifest, Upload, Download, Prüfsummen,
Token-Schutz, Vorgängerversion, Rollback-Tausch, Aufräumen und die Kompatibilität mit
`Apps/NeroLauncher/electron/discovery.cjs`.

## Veröffentlichen (Sites)

Deploy-Manifest: `NeroEcosystem/UpdatePortal/deploy.json` (Worker `worker.js`, Assets `public/`).
Environments: `preview` (eigenes R2-Bucket) und `production` (eigenes R2-Bucket), daher müssen
Updates für die Produktionsseite dort erneut hochgeladen werden.

| Environment | Status | URL |
| --- | --- | --- |
| Preview | veröffentlicht, R2 `FILES` + Secret `PORTAL_TOKEN` eingerichtet | `https://nero-update-portal-64gh6w-preview.freebuff.site` |
| Production | veröffentlicht, R2 `FILES` + Secret `PORTAL_TOKEN` eingerichtet; `NeroLauncher 2.1.0` veröffentlicht, Vorgänger `2.0.3` für Rollback (Vorgängerversionen je Programm möglich; Gaming-Installer nicht im Portal) | `https://nero-update-portal-64gh6w.freebuff.site` |

Site-ID: `1c6e45d4-2bfb-47c3-968a-f6ac7d310a31` (siehe `site.json`).
