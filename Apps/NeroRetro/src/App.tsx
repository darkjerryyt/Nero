import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gamepad2,
  Info,
  Library,
  Settings as SettingsIcon,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { GamingShell, Notice, useGamingPrefs } from '@nero/gaming';
import { api, onRetroEvent } from './core/api';
import type { EmulatorsResponse, RetroLibrary, SessionState } from './core/types';
import { Overview } from './components/Overview';
import { LibraryView } from './components/LibraryView';
import { GameDetail } from './components/GameDetail';
import { ImportView } from './components/ImportView';
import { EmulatorsView } from './components/EmulatorsView';
import { CompatView } from './components/CompatView';
import { SettingsView } from './components/SettingsView';
import { SessionBar } from './components/SessionBar';

const APP_VERSION = '1.0.0';

type SectionId = 'overview' | 'library' | 'import' | 'emulators' | 'compat' | 'settings';

interface Toast {
  tone: 'ok' | 'err' | 'info';
  text: string;
}

export default function App() {
  const { lang, prefs, setLang, setTheme } = useGamingPrefs();
  const [section, setSection] = useState<SectionId>('overview');
  const [library, setLibrary] = useState<RetroLibrary | null>(null);
  const [root, setRoot] = useState('');
  const [emulators, setEmulators] = useState<EmulatorsResponse | null>(null);
  const [sessionState, setSessionState] = useState<SessionState>({ active: false, session: null });
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [importPaths, setImportPaths] = useState<string[]>([]);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState('');
  const [startingGameId, setStartingGameId] = useState('');
  const [installState, setInstallState] = useState<{ id: string; output: string; running: boolean } | null>(null);
  const startingRef = useRef(false);

  const notify = useCallback((tone: Toast['tone'], text: string) => {
    setToast({ tone, text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), tone === 'err' ? 7200 : 4600);
  }, []);

  const refreshLibrary = useCallback(async () => {
    const r = await api.library();
    if (r.ok) {
      setLibrary(r.library);
      if (r.root) setRoot(r.root);
      return r.library;
    }
    throw new Error(r.error || 'Bibliothek konnte nicht geladen werden.');
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const r = await api.sessionGet();
      if (r.ok) setSessionState({ active: !!r.active, session: r.session || null });
    } catch {
      /* Sitzungsstatus optional */
    }
  }, []);

  const refreshEmulators = useCallback(async () => {
    const r = await api.emulators();
    setEmulators(r);
    if (!r.ok) throw new Error(r.error || 'Emulatorerkennung fehlgeschlagen.');
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [libRes, emuRes, sesRes] = await Promise.allSettled([api.library(), api.emulators(), api.sessionGet()]);
        if (!alive) return;
        if (libRes.status === 'fulfilled' && libRes.value.ok) {
          setLibrary(libRes.value.library);
          setRoot(libRes.value.root || '');
        } else {
          setBootError(libRes.status === 'rejected' ? String((libRes.reason as Error)?.message || libRes.reason) : libRes.value.error || 'Bibliothek konnte nicht geladen werden.');
        }
        if (emuRes.status === 'fulfilled') setEmulators(emuRes.value);
        if (sesRes.status === 'fulfilled' && sesRes.value.ok) setSessionState({ active: !!sesRes.value.active, session: sesRes.value.session || null });
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const off = onRetroEvent((ev) => {
      const type = String(ev.type || '');
      if (type === 'emulator-install-progress') {
        const id = String(ev.id || '');
        const chunk = String(ev.output || '');
        setInstallState((prev) => ({
          id,
          output: (prev && prev.id === id ? `${prev.output}\n${chunk}` : chunk).slice(-16000),
          running: true,
        }));
      } else if (type === 'emulator-install-done') {
        setInstallState((prev) => (prev ? { ...prev, running: false } : prev));
        void refreshEmulators().catch(() => undefined);
      } else if (type === 'session') {
        const s = ev.session as SessionState['session'] | undefined;
        if (s) setSessionState({ active: !!s.endedAt ? false : true, session: s });
        void refreshSession();
      } else if (type === 'result') {
        void refreshLibrary().catch(() => undefined);
        void refreshSession();
        const result = String(ev.result || '');
        const detail = String(ev.detail || '');
        const s = ev.session as SessionState['session'] | null;
        if (result === 'failed') {
          notify('err', `${s?.gameName || 'Spiel'}: ${detail || 'Start fehlgeschlagen.'}`);
        } else if (result === 'unverified') {
          notify('info', `${s?.gameName || 'Spiel'}: ${detail || 'Start nicht bestätigt.'}`);
        }
      }
    });
    return off;
  }, [notify, refreshEmulators, refreshLibrary, refreshSession]);

  const openGame = useCallback((gameId: string) => {
    setSelectedGameId(gameId);
    setSection('library');
  }, []);

  const navigate = useCallback((next: string) => {
    const id = next as SectionId;
    if (id === 'library') setSelectedGameId(null);
    setSection(id);
  }, []);

  const startGame = useCallback(async (gameId: string, profileId?: string) => {
    if (startingRef.current) return;
    if (sessionState.active) {
      notify('info', 'Es läuft bereits eine Sitzung. Bitte zuerst beenden.');
      return;
    }
    startingRef.current = true;
    setStartingGameId(gameId);
    try {
      const r = await api.sessionStart(gameId, profileId);
      if (r.library) setLibrary(r.library);
      await refreshSession();
      if (r.ok) {
        const s = r.session;
        if (s && s.verified) {
          notify('ok', `${s.gameName}: Start bestätigt (${s.verifyDetail}).`);
        } else if (s) {
          notify('info', `${s.gameName}: Sitzung läuft, Start wird noch geprüft.`);
        } else {
          notify('ok', 'Sitzung gestartet.');
        }
      } else {
        const extra = r.suggestions && r.suggestions.length ? ` Alternative: ${r.suggestions[0]}` : '';
        notify('err', `Start fehlgeschlagen (${r.code || 'FEHLER'}): ${r.error || 'Unbekannter Fehler.'}${extra}`);
      }
    } catch (e) {
      notify('err', `Start fehlgeschlagen: ${String((e as Error).message || e)}`);
    } finally {
      startingRef.current = false;
      setStartingGameId('');
      void refreshSession();
    }
  }, [notify, refreshSession, sessionState.active]);

  const detectedCount = (emulators?.emulators || []).filter((e) => e.detected).length;
  const emulatorTotal = (emulators?.emulators || []).length;
  const selectedGame = selectedGameId ? library?.games.find((g) => g.id === selectedGameId) || null : null;

  const sections = [
    { id: 'overview', label: lang === 'de' ? 'Übersicht' : 'Overview', icon: <Gamepad2 size={15} /> },
    { id: 'library', label: lang === 'de' ? 'Bibliothek' : 'Library', icon: <Library size={15} />, badge: library ? library.games.length : undefined },
    { id: 'import', label: lang === 'de' ? 'Import' : 'Import', icon: <Upload size={15} /> },
    { id: 'emulators', label: lang === 'de' ? 'Emulatoren' : 'Emulators', icon: <Cpu size={15} />, badge: emulators ? `${detectedCount}/${emulatorTotal}` : undefined },
    { id: 'compat', label: lang === 'de' ? 'Kompatibilität' : 'Compatibility', icon: <ShieldCheck size={15} />, badge: library ? library.compat.length : undefined },
    { id: 'settings', label: lang === 'de' ? 'Einstellungen' : 'Settings', icon: <SettingsIcon size={15} /> },
  ];

  return (
    <GamingShell
      appId="neroretro"
      name="NeroRetro"
      subtitle={lang === 'de' ? 'Retro-Gaming & Emulatoren' : 'Retro gaming & emulators'}
      version={APP_VERSION}
      lang={lang}
      theme={prefs.theme}
      onLang={setLang}
      onTheme={setTheme}
      sections={sections}
      active={section}
      onSection={(id) => navigate(id)}
      headerRight={(
        <>
          {sessionState.active && sessionState.session ? (
            <button type="button" className="g-offline-pill retro-header-session" onClick={() => openGame(sessionState.session!.gameId)} title="Laufende Sitzung – Details öffnen">
              <span className="retro-pulse-dot" data-state={sessionState.session.verified ? 'ok' : 'warn'} />
              {lang === 'de' ? 'Sitzung' : 'Session'}: {sessionState.session.gameName}
            </button>
          ) : (
            <span className="g-offline-pill">
              <span className="g-dot" /> {lang === 'de' ? 'Bereit' : 'Ready'}
            </span>
          )}
        </>
      )}
    >
      {toast && (
        <div className={`retro-toast tone-${toast.tone}`} role="status">
          {toast.tone === 'ok' ? <CheckCircle2 size={15} /> : toast.tone === 'err' ? <AlertTriangle size={15} /> : <Info size={15} />}
          <span>{toast.text}</span>
          <button type="button" className="retro-toast-close" onClick={() => setToast(null)} aria-label="Meldung schließen"><X size={13} /></button>
        </div>
      )}

      <SessionBar
        sessionState={sessionState}
        library={library}
        onLibrary={setLibrary}
        notify={notify}
        onOpenGame={openGame}
      />

      {bootError && (
        <Notice tone="err">
          <AlertTriangle size={14} /> {bootError}
        </Notice>
      )}

      {loading && !library ? (
        <div className="retro-page"><Notice tone="info">NeroRetro wird geladen …</Notice></div>
      ) : (
        <>
          {section === 'overview' && (
            <Overview
              library={library}
              emulators={emulators}
              sessionState={sessionState}
              onOpenGame={openGame}
              onNavigate={navigate}
              onRefreshEmulators={async () => {
                try { await refreshEmulators(); } catch (e) { notify('err', String((e as Error).message || e)); throw e; }
              }}
              notify={notify}
            />
          )}

          {section === 'library' && (
            selectedGame && library ? (
              <GameDetail
                game={selectedGame}
                library={library}
                emulators={emulators}
                sessionState={sessionState}
                starting={startingGameId === selectedGame.id}
                onBack={() => setSelectedGameId(null)}
                onLibrary={setLibrary}
                onStartGame={startGame}
                onRemoved={() => { setSelectedGameId(null); void refreshLibrary().catch(() => undefined); }}
                onNavigate={navigate}
                notify={notify}
              />
            ) : (
              <LibraryView
                library={library}
                selectedGameId={null}
                onSelect={(id) => setSelectedGameId(id)}
                onStartGame={startGame}
                startingGameId={startingGameId}
                onNavigate={navigate}
              />
            )
          )}

          {section === 'import' && (
            <ImportView
              emulators={emulators}
              incomingPaths={importPaths}
              onConsumedPaths={() => setImportPaths([])}
              onLibrary={(lib) => { setLibrary(lib); }}
              onOpenGame={(id) => { openGame(id); }}
              notify={notify}
            />
          )}

          {section === 'emulators' && (
            <EmulatorsView
              emulators={emulators}
              installState={installState}
              onEmulators={setEmulators}
              notify={notify}
            />
          )}

          {section === 'compat' && (
            <CompatView library={library} onLibrary={setLibrary} notify={notify} />
          )}

          {section === 'settings' && (
            <SettingsView root={root} library={library} onLibrary={setLibrary} notify={notify} />
          )}
        </>
      )}
    </GamingShell>
  );
}
