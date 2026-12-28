# NERO GAMING SUITE – Release-Manifest

Release: **NERO GAMING SUITE 1.0.0 / NERO ECOSYSTEM 2.1.0 + NeroControl 1.1.0 + Nero Launcher 2.4.0 + NeroMonitor 1.1.0** · Datum: 28.12.2026

## Windows-Installer (NSIS x64, unsigniert)

Alle Dateien liegen in `Releases/Windows/`. Prüfsummen: `Releases/SHA256SUMS.txt`
(44 Einträge, Format `<sha256> *Windows/<Datei>` inkl. NeroControl 1.1.0, NeroLauncher 2.4.0 und NeroMonitor 1.1.0).

| App-ID | Programm | Version | Installer | Bytes | SHA-256 |
| --- | --- | --- | --- | ---: | --- |
| `nerolauncher` | Nero Launcher | 2.4.0 | `NeroLauncher-Setup-2.4.0.exe` | 102.128.170 | `b1d633420f29b707acc93bdfc80db8d9ebcfe9abf681ab72f91e1172c64dc3f8` |
| `nerolauncher` (Rollback) | Nero Launcher | 2.2.0 | `NeroLauncher-Setup-2.2.0.exe` | 102.125.122 | `3bb1e51c2dc4b732a116411d1be1fae2ae723323bccc32d828524ac46c929cfd` |
| `nerocontrol` | NeroControl | 1.1.0 | `NeroControl-Setup-1.1.0.exe` | 102.016.101 | `c1f2d216068d1fbd6dd9eab39c937d9a9cbf97af6c7cebc146470ae5ea0e2e0d` |
| `nerocontrol` (Rollback) | NeroControl | 1.0.0 | `NeroControl-Setup-1.0.0.exe` | 101.993.342 | `82b60099c154a643552478e40dc2f4dd2780c7775828b3b325de97667d9c8fcd` |
| `neromonitor` | NeroMonitor | 1.1.0 | `NeroMonitor-Setup-1.1.0.exe` | 101.982.169 | `07542224486aad5148fb174892367e00bbe48dd1275d8bb4812aea2b515df60a` |
| `neromonitor` (Rollback) | NeroMonitor | 1.0.0 | `NeroMonitor-Setup-1.0.0.exe` | 101.980.587 | `a5f7afbae62914a95823452782c7f046d2ed929a85e931efec369b3c6a2dac2e` |
| `neroping` | NeroPing | 1.0.0 | `NeroPing-Setup-1.0.0.exe` | 101.978.310 | `17b6ddaaad05296a53853656c9c87d38ab4878e07be892de2067c3b77e468a77` |
| `neroinput` | NeroInput | 1.0.0 | `NeroInput-Setup-1.0.0.exe` | 101.983.029 | `19422e4c860aa02ad0c3158730339a0da0f7b756dbcb12e7c38754ac23a06cbc` |
| `nerogamehub` | NeroGameHub | 1.0.0 | `NeroGameHub-Setup-1.0.0.exe` | 101.981.883 | `eca7bbd7ecfa74db5da3930ed38c77a961dae2c220b92f5c81e89fe37488cbec` |
| `nerostorage` | NeroStorage | 1.0.0 | `NeroStorage-Setup-1.0.0.exe` | 101.974.401 | `b67ac8d63c6d30bf2eba77d3e73425791bb77973114e01355b599a711b603bc5` |
| `neroreplay` | NeroReplay | 1.0.0 | `NeroReplay-Setup-1.0.0.exe` | 101.987.521 | `c05258856ff65aa75e8dc50b3ebef1c5cddbbb9206668cd3a0ed955bd19c0020` |

`CompanyName`: Nero Ecosystem · Produktversionen: 1.0.0 / 1.1.0 (NeroControl) / 2.1.0.
NeroControl 1.1.0 enthält den Helfer `NeroViGEmBridge.exe` als `extraResources` (`resources/NeroViGEmBridge.exe`) und nutzt den separat installierten ViGEmBus-Treiber (nicht gebündelt).

## Unveränderte Bestandsprogramme

| Programm | Version | Installer |
| --- | --- | --- |
| NeroText | 2.0.3 | `NeroText-Setup-2.0.3.exe` |
| NeroTabelle | 2.0.3 | `NeroTabelle-Setup-2.0.3.exe` |
| NeroSlides | 2.0.3 | `NeroSlides-Setup-2.0.3.exe` |
| NeroNotizen | 2.0.0 | `NeroNotizen-Setup-2.0.0.exe` |
| NeroEdit | 1.0.0 | `NeroEdit-Setup-1.0.0.exe` |
| NeroCut | 0.3.1 | `NeroCut-0.3.1-win-x64.exe` (portabel) |
| NeroPrint | 1.1.0 | `NeroPrint-Setup-1.1.0.exe` |

## Android

Keine Gaming-APKs in diesem Release. Die Gaming-Einträge in `Tools/apps.json` und
im Launcher-Manifest führen Paketnamen und Android-Version 1.0.0 für eine spätere
Erweiterung; gebaut wurden nur Windows-Installer. Bestehende Android-APKs bleiben
unverändert auf 2.0.0 (NeroCut 0.1.1, NeroPrint 1.1.0).

## Veröffentlichung / Update-Quelle

- **Lokal:** alle acht neuen Installer in `Releases/Windows/`, Prüfsummen in
  `Releases/SHA256SUMS.txt`; der Launcher findet sie im Update-Center.
- **Portal Production:** `https://nero-update-portal-64gh6w.freebuff.site`
  - Stand der letzten Veröffentlichung: Launcher **2.2.0** (Vorgänger 2.1.0), NeroControl 1.1.0, übrige Programme wie oben; NeroMonitor **1.0.0**.
  - **Launcher 2.4.0 und NeroMonitor 1.1.0 sind lokal gebaut und geprüft, aber noch nicht im Portal veröffentlicht** (Freigabe des Nutzers ausstehend). Nach Freigabe wird 2.4.0 mit Vorgänger 2.2.0 und 1.1.0 mit Vorgänger 1.0.0 hochgeladen.
  - Die sieben Gaming-Programme ab Version 1.0.0 sind im Portal; neue Gaming-Versionen nur nach ausdrücklicher Freigabe.
- **Installation:** Installer starten (stille Installation `/S` möglich; in Git Bash
  `MSYS2_ARG_CONV_EXCL='*'` setzen). Installationsziel pro Benutzer:
  `%LOCALAPPDATA%\Programs\<Name>\`.
- **Deinstallation:** Windows-Einstellungen → Apps oder
  `%LOCALAPPDATA%\Programs\<Name>\Uninstall <Name>.exe /S`.
- **Rollback:** Launcher 2.0.3 bleibt als Vorgängerversion im Portal und als
  `NeroLauncher-Setup-2.0.3.exe` in `Releases/Windows/`. Für die Gaming-Programme
  existiert nur Version 1.0.0; künftige Versionen liefern eine Vorgängerversion mit.
- **Sicherheit:** Installer sind nicht signiert (kein Zertifikat); SHA-256 vor der
  Installation mit `SHA256SUMS.txt` bzw. im Update-Center prüfen.

## Release-Notizen / Änderungsprotokoll

Die Änderungsprotokolle sind im Launcher eingebettet
(`Apps/NeroLauncher/electron/release-notes.cjs`) und in `Documentation/CHANGELOG.md`,
`Documentation/NERO-GAMING-TEST-REPORT.md`, `Documentation/NERO-GAMING-FEATURE-MATRIX.md`
sowie `Documentation/NERO-GAMING-DEVICE-COMPATIBILITY.md` dokumentiert.
