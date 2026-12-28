import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Circle,
  Download,
  Film,
  FolderOpen,
  HardDrive,
  Loader2,
  Mic,
  Monitor,
  RefreshCw,
  Save,
  Scissors,
  Settings as SettingsIcon,
  Square,
  Star,
  Tag,
  Trash2,
  Video,
  Volume2,
} from 'lucide-react';
import { createLogger } from '@nero/platform';
import {
  GamingShell,
  MetricCard,
  Modal,
  Notice,
  PageHead,
  Panel,
  Pill,
  EmptyState,
  collectGamingDiagnostics,
  exportGamingJson,
  formatLocalTime,
  gamingInvoke,
  nowStamp,
  publishGamingState,
  useGamingPrefs,
} from '@nero/gaming';
import {
  BUFFER_PRESETS,
  DEFAULT_SETTINGS,
  bufferMaxBytes,
  effectiveVideoBitrate,
  estimateClipBytes,
  formatBytesShort,
  formatClock,
  normalizeSettings,
  pickMimeType,
  resolutionConstraints,
  safeClipName,
  validateTrimRange,
  type ClipInput,
  type ClipMeta,
  type ClipSource,
  type ReplaySettings,
} from './core/replay';

const REPLAY_VERSION = '1.1.0';

interface ReplaySource {
  id: string;
  name: string;
  type: 'screen' | 'window';
  thumbnail: string;
}

interface ClipRow extends ClipMeta {
  path?: string;
  exists?: boolean;
}

interface HotkeyResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  registered?: { action: string; accelerator: string }[];
  failed?: { action: string; accelerator: string; error: string }[];
  hotkeys?: { toggle: string; replay: string; screenshot: string };
}

interface ReplayInfo {
  ok?: boolean;
  clipsDir?: string;
  shotsDir?: string;
  dataDir?: string;
  version?: string;
}

interface AudioInfo {
  hasAudio: boolean;
  microphone: boolean;
  systemAudio: boolean;
}

interface PreviousSegment {
  blob: Blob;
  durationMs: number;
  endedAt: number;
  mimeType: string;
  hasAudio: boolean;
}

interface Message {
  kind: 'ok' | 'warn' | 'err';
  text: string;
}

interface ElectronBridgeWithOn {
  on?: (channel: string, cb: (data: unknown) => void) => () => void;
}

function bytesToBlob(data: unknown, type: string): Blob {
  if (data instanceof ArrayBuffer) return new Blob([data], { type });
  if (data instanceof Uint8Array) {
    const copy = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    return new Blob([copy], { type });
  }
  const maybe = data as { type?: string; data?: number[] } | null;
  if (maybe && maybe.type === 'Buffer' && Array.isArray(maybe.data)) {
    return new Blob([new Uint8Array(maybe.data)], { type });
  }
  if (Array.isArray(data)) return new Blob([new Uint8Array(data)], { type });
  return new Blob([], { type });
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export default function App() {
  const logger = useMemo(() => createLogger('neroreplay'), []);
  const { lang, t, prefs, setLang, setTheme } = useGamingPrefs();

  const [section, setSection] = useState('overview');
  const [settings, setSettings] = useState<ReplaySettings>(() => normalizeSettings(DEFAULT_SETTINGS));
  const [dirty, setDirty] = useState(false);
  const [sources, setSources] = useState<ReplaySource[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [captureState, setCaptureState] = useState<'idle' | 'manual' | 'instant'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [bufferBytes, setBufferBytes] = useState(0);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<Message | null>(null);
  const [hotkeyState, setHotkeyState] = useState<HotkeyResult | null>(null);
  const [info, setInfo] = useState<ReplayInfo | null>(null);
  const [clips, setClips] = useState<ClipRow[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'favorites' | 'videos' | 'screenshots'>('all');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState({ name: '', tags: '', game: '', note: '' });
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(1);
  const [trimProgress, setTrimProgress] = useState(0);
  const [deletePending, setDeletePending] = useState<ClipRow | null>(null);
  const [lastClip, setLastClip] = useState<{ name: string; at: number; duration: number } | null>(null);
  const [streamTick, setStreamTick] = useState(0);
  const [codecSupport, setCodecSupport] = useState<string[]>([]);
  const [mimePreview] = useState(() => pickMimeType(DEFAULT_SETTINGS.encoderPreference));

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const visibleVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rawStreamsRef = useRef<MediaStream[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<{ blob: Blob; at: number; bytes: number }[]>([]);
  const recorderMimeRef = useRef('video/webm');
  const modeRef = useRef<'idle' | 'manual' | 'instant'>('idle');
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const captureStartRef = useRef(0);
  const segmentStartRef = useRef(0);
  const stopIntentRef = useRef<null | 'save-manual' | 'discard' | 'rotate' | 'save-instant-active'>(null);
  const pendingDurationRef = useRef(0);
  const previousSegmentRef = useRef<PreviousSegment | null>(null);
  const rotationTimerRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const audioInfoRef = useRef<AudioInfo>({ hasAudio: false, microphone: false, systemAudio: false });
  const dimensionsRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const autoGameRef = useRef('');
  const clipsRef = useRef<ClipRow[]>([]);
  clipsRef.current = clips;
  const previewUrlRef = useRef('');
  const settingsLoadedRef = useRef(false);
  const hotkeysRequestedRef = useRef(false);
  const actionsRef = useRef<{
    toggle?: () => void;
    replay?: () => void;
    screenshot?: () => void;
    stopAll?: () => void;
    watchGames?: () => void;
  }>({});
  const autoStartRef = useRef<(game: string) => Promise<void>>(async () => undefined);

  const selectedClip = clips.find((c) => c.id === selectedClipId) || null;

  function notify(kind: Message['kind'], text: string) {
    setMessage({ kind, text });
    if (kind === 'err') logger.error(text);
    else if (kind === 'warn') logger.warn(text);
    else logger.info(text);
  }

  function setMode(mode: 'idle' | 'manual' | 'instant') {
    modeRef.current = mode;
    setCaptureState(mode);
  }

  /* ------------------------- Daten laden ------------------------- */

  async function refreshSources(open = false) {
    setSourcesLoading(true);
    try {
      const res = await gamingInvoke<{ ok: boolean; sources?: ReplaySource[]; error?: string }>('nero:gaming:replay-sources');
      if (!res?.ok) throw new Error(res?.error || 'Quellen konnten nicht geladen werden.');
      const list = res.sources || [];
      setSources(list);
      if (!selectedSourceId && list.length) {
        const preferred = list.find((s) => s.type === 'screen') || list[0];
        setSelectedSourceId(preferred.id);
        void gamingInvoke('nero:gaming:replay-select-source', { id: preferred.id }).catch(() => undefined);
      }
      if (open) setSourcePickerOpen(true);
    } catch (e) {
      notify('err', t(`Quellen konnten nicht geladen werden: ${errorText(e)}`, `Could not load sources: ${errorText(e)}`));
    } finally {
      setSourcesLoading(false);
    }
  }

  async function refreshClips() {
    try {
      const res = await gamingInvoke<{ ok: boolean; clips?: ClipRow[]; error?: string }>('nero:gaming:replay-clips-list');
      if (!res?.ok) throw new Error(res?.error || 'Clip-Liste konnte nicht geladen werden.');
      setClips(res.clips || []);
      setSelectedClipId((prev) => {
        if (prev && res.clips && res.clips.some((c) => c.id === prev)) return prev;
        return prev;
      });
    } catch (e) {
      notify('err', t(`Clip-Liste konnte nicht geladen werden: ${errorText(e)}`, `Could not load clips: ${errorText(e)}`));
    }
  }

  async function registerHotkeys() {
    try {
      const res = await gamingInvoke<HotkeyResult>('nero:gaming:replay-hotkeys-register', { hotkeys: settingsRef.current.hotkeys });
      setHotkeyState(res);
      return res;
    } catch (e) {
      setHotkeyState({ ok: false, failed: [{ action: '*', accelerator: '', error: errorText(e) }] });
      return null;
    }
  }

  async function selectSource(id: string) {
    if (modeRef.current !== 'idle') {
      notify('warn', t('Quelle kann während einer Aufnahme nicht gewechselt werden.', 'The source cannot be changed while capturing.'));
      return;
    }
    setSelectedSourceId(id);
    try {
      await gamingInvoke('nero:gaming:replay-select-source', { id });
    } catch (e) {
      notify('warn', t(`Quelle konnte nicht gesetzt werden: ${errorText(e)}`, `Could not select source: ${errorText(e)}`));
    }
    setSourcePickerOpen(false);
  }

  function patchSettings(patch: Partial<ReplaySettings>) {
    setSettings((prev) => normalizeSettings({ ...prev, ...patch }));
    setDirty(true);
  }

  async function saveSettings() {
    setBusy('settings');
    try {
      const next = normalizeSettings(settingsRef.current);
      const res = await gamingInvoke<{ ok: boolean; settings?: ReplaySettings; hotkeys?: HotkeyResult; error?: string }>(
        'nero:gaming:replay-settings-set',
        { settings: next },
      );
      if (!res?.ok) throw new Error(res?.error || 'Speichern fehlgeschlagen.');
      const saved = normalizeSettings(res.settings || next);
      setSettings(saved);
      setDirty(false);
      if (res.hotkeys) setHotkeyState(res.hotkeys);
      notify('ok', t('Einstellungen gespeichert.', 'Settings saved.'));
      if (modeRef.current === 'instant') scheduleRotation();
    } catch (e) {
      notify('err', t(`Einstellungen konnten nicht gespeichert werden: ${errorText(e)}`, `Could not save settings: ${errorText(e)}`));
    } finally {
      setBusy('');
    }
  }

  /* ------------------------- Stream und Aufnahme ------------------------- */

  function clearRotationTimer() {
    if (rotationTimerRef.current !== null) {
      window.clearTimeout(rotationTimerRef.current);
      rotationTimerRef.current = null;
    }
  }

  function scheduleRotation() {
    clearRotationTimer();
    if (modeRef.current !== 'instant') return;
    const targetMs = Math.max(5, settingsRef.current.bufferSeconds) * 1000;
    const elapsedMs = Math.max(0, Date.now() - segmentStartRef.current);
    const wait = Math.max(1500, targetMs - elapsedMs);
    rotationTimerRef.current = window.setTimeout(() => {
      rotationTimerRef.current = null;
      const rec = recorderRef.current;
      if (rec && rec.state === 'recording' && modeRef.current === 'instant') {
        stopIntentRef.current = 'rotate';
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
      }
    }, wait);
  }

  function closeStream() {
    clearRotationTimer();
    for (const s of rawStreamsRef.current) {
      for (const tr of s.getTracks()) {
        try {
          tr.stop();
        } catch {
          /* ignore */
        }
      }
    }
    rawStreamsRef.current = [];
    streamRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    for (const v of [videoRef.current, visibleVideoRef.current]) {
      if (v) {
        try {
          v.srcObject = null;
        } catch {
          /* ignore */
        }
      }
    }
    previousSegmentRef.current = null;
    setBufferBytes(0);
    setStreamTick((x) => x + 1);
  }

  async function mixWithMicrophone(displayStream: MediaStream, micStream: MediaStream): Promise<MediaStream | null> {
    try {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      const ctx = new AudioCtor();
      audioCtxRef.current = ctx;
      const dest = ctx.createMediaStreamDestination();
      const sysTracks = displayStream.getAudioTracks();
      if (sysTracks.length) {
        const sysSource = ctx.createMediaStreamSource(new MediaStream(sysTracks));
        sysSource.connect(dest);
      }
      const micSource = ctx.createMediaStreamSource(micStream);
      micSource.connect(dest);
      const mixed = new MediaStream([...displayStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
      return mixed;
    } catch {
      return null;
    }
  }

  async function openStream(): Promise<MediaStream> {
    if (streamRef.current) return streamRef.current;
    if (!selectedSourceId) {
      await refreshSources();
      if (!selectedSourceId) throw new Error(t('Keine Aufnahmequelle ausgewählt.', 'No capture source selected.'));
    }
    try {
      await gamingInvoke('nero:gaming:replay-select-source', { id: selectedSourceId });
    } catch {
      /* Quelle wird von Electron trotzdem über die erste Bildschirmquelle gewählt */
    }
    const s = settingsRef.current;
    let audioRequested = s.systemAudio;
    let display: MediaStream;
    try {
      display = await navigator.mediaDevices.getDisplayMedia({
        video: resolutionConstraints(s.resolution, s.fps),
        audio: audioRequested,
      });
    } catch (e) {
      if (audioRequested) {
        try {
          display = await navigator.mediaDevices.getDisplayMedia({
            video: resolutionConstraints(s.resolution, s.fps),
            audio: false,
          });
          audioRequested = false;
          notify('warn', t('Systemaudio war nicht verfügbar; Aufnahme läuft ohne Systemton.', 'System audio was not available; capturing without system sound.'));
        } catch (e2) {
          throw new Error(t(`Bildschirmaufnahme konnte nicht gestartet werden: ${errorText(e2)}`, `Screen capture could not start: ${errorText(e2)}`));
        }
      } else {
        throw new Error(t(`Bildschirmaufnahme konnte nicht gestartet werden: ${errorText(e)}`, `Screen capture could not start: ${errorText(e)}`));
      }
    }
    rawStreamsRef.current = [display];
    let finalStream = display;
    let hasMic = false;
    if (s.mic) {
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        rawStreamsRef.current.push(mic);
        const mixed = await mixWithMicrophone(display, mic);
        if (mixed) {
          finalStream = mixed;
          hasMic = true;
        } else {
          notify('warn', t('Mikrofon konnte nicht gemischt werden; Aufnahme läuft ohne Mikrofon.', 'Microphone could not be mixed; capturing without microphone.'));
        }
      } catch (e) {
        notify('warn', t(`Mikrofon nicht verfügbar: ${errorText(e)}`, `Microphone not available: ${errorText(e)}`));
      }
    }
    const hasSystemAudio = display.getAudioTracks().length > 0;
    audioInfoRef.current = {
      hasAudio: finalStream.getAudioTracks().length > 0,
      microphone: hasMic,
      systemAudio: hasSystemAudio && audioRequested,
    };
    const vTrack = display.getVideoTracks()[0];
    const st = vTrack && typeof vTrack.getSettings === 'function' ? vTrack.getSettings() : {};
    dimensionsRef.current = {
      width: Number(st.width) || 0,
      height: Number(st.height) || 0,
    };
    streamRef.current = finalStream;
    previousSegmentRef.current = null;
    vTrack?.addEventListener('ended', () => {
      actionsRef.current.stopAll?.();
    });
    setStreamTick((x) => x + 1);
    return finalStream;
  }

  function createRecorder(mode: 'manual' | 'instant') {
    const stream = streamRef.current;
    if (!stream) throw new Error('Kein Aufnahme-Stream.');
    if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder ist in dieser Umgebung nicht verfügbar.');
    const s = settingsRef.current;
    const mime = pickMimeType(s.encoderPreference);
    if (!mime) throw new Error('Kein unterstützter WebM-Encoder gefunden.');
    const rec = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: Math.round(effectiveVideoBitrate(s.bitrateMbps, s.quality) * 1_000_000),
      audioBitsPerSecond: 192_000,
    });
    chunksRef.current = [];
    recorderMimeRef.current = mime;
    segmentStartRef.current = Date.now();
    setBufferBytes(previousSegmentRef.current?.blob.size ?? 0);
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push({ blob: ev.data, at: Date.now(), bytes: ev.data.size });
        const active = chunksRef.current.reduce((sum, c) => sum + c.bytes, 0);
        setBufferBytes((previousSegmentRef.current?.blob.size ?? 0) + active);
      }
    };
    rec.onerror = () => {
      const text = t('Die Aufnahme wurde von der Aufnahme-Engine abgebrochen.', 'The recording was aborted by the capture engine.');
      notify('err', text);
      logger.error('MediaRecorder-Fehler');
    };
    rec.onstop = () => {
      void handleRecorderStop(rec, mode).catch((e) => {
        logger.error('Nachbereitung der Aufnahme fehlgeschlagen', e);
        notify('err', t(`Nachbereitung fehlgeschlagen: ${errorText(e)}`, `Post-processing failed: ${errorText(e)}`));
        savingRef.current = false;
        setBusy('');
        setMode('idle');
        closeStream();
      });
    };
    recorderRef.current = rec;
    rec.start(1000);
    if (mode === 'instant') scheduleRotation();
  }

  async function startManual() {
    if (modeRef.current !== 'idle' || savingRef.current) return;
    setBusy('start');
    try {
      await openStream();
      createRecorder('manual');
      captureStartRef.current = Date.now();
      setElapsed(0);
      setMode('manual');
      setMessage(null);
      notify('ok', t('Aufnahme gestartet.', 'Recording started.'));
    } catch (e) {
      notify('err', errorText(e));
      if (!recorderRef.current) closeStream();
      setMode('idle');
    } finally {
      setBusy('');
    }
  }

  function stopManual() {
    if (modeRef.current !== 'manual') return;
    const rec = recorderRef.current;
    if (!rec) {
      setMode('idle');
      closeStream();
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setBusy('save');
    pendingDurationRef.current = Date.now() - captureStartRef.current;
    stopIntentRef.current = 'save-manual';
    try {
      rec.stop();
    } catch (e) {
      savingRef.current = false;
      setBusy('');
      stopIntentRef.current = null;
      notify('err', t(`Stoppen fehlgeschlagen: ${errorText(e)}`, `Stopping failed: ${errorText(e)}`));
    }
  }

  async function armInstantInternal(autoGame = '') {
    if (modeRef.current !== 'idle' || savingRef.current) return;
    setBusy('start');
    try {
      await openStream();
      previousSegmentRef.current = null;
      createRecorder('instant');
      captureStartRef.current = Date.now();
      autoGameRef.current = autoGame;
      setElapsed(0);
      setMode('instant');
      setMessage(null);
      notify(
        'ok',
        autoGame
          ? t(`Instant Replay für ${autoGame} aktiviert.`, `Instant Replay armed for ${autoGame}.`)
          : t(
              `Instant Replay aktiviert (Puffer ${settingsRef.current.bufferSeconds} s).`,
              `Instant Replay armed (buffer ${settingsRef.current.bufferSeconds} s).`,
            ),
      );
    } catch (e) {
      notify('err', errorText(e));
      if (!recorderRef.current) closeStream();
      setMode('idle');
    } finally {
      setBusy('');
    }
  }

  async function armInstant() {
    autoGameRef.current = '';
    await armInstantInternal('');
  }

  function disarmInstant() {
    if (modeRef.current !== 'instant') return;
    const rec = recorderRef.current;
    if (!rec) {
      setMode('idle');
      closeStream();
      return;
    }
    if (savingRef.current) return;
    clearRotationTimer();
    stopIntentRef.current = 'discard';
    try {
      rec.stop();
    } catch {
      setMode('idle');
      closeStream();
    }
  }

  async function handleRecorderStop(rec: MediaRecorder, mode: 'manual' | 'instant') {
    recorderRef.current = null;
    clearRotationTimer();
    const intent = stopIntentRef.current;
    stopIntentRef.current = null;
    const chunks = chunksRef.current.slice();
    chunksRef.current = [];
    const mime = rec.mimeType || recorderMimeRef.current || 'video/webm';
    const durationMs = Math.max(0, Date.now() - segmentStartRef.current);

    if (intent === 'rotate' || intent === 'save-instant-active') {
      const blob = new Blob(chunks.map((c) => c.blob), { type: mime });
      if (intent === 'rotate') {
        if (blob.size > 0 && durationMs > 400) {
          previousSegmentRef.current = {
            blob,
            durationMs,
            endedAt: Date.now(),
            mimeType: mime,
            hasAudio: audioInfoRef.current.hasAudio,
          };
        }
        setBufferBytes(previousSegmentRef.current?.blob.size ?? 0);
        if (modeRef.current === 'instant' && streamRef.current) {
          try {
            createRecorder('instant');
          } catch (e) {
            notify('err', t(`Pufferrotation fehlgeschlagen: ${errorText(e)}`, `Buffer rotation failed: ${errorText(e)}`));
            setMode('idle');
            closeStream();
          }
        } else {
          setMode('idle');
        }
        return;
      }
      try {
        if (blob.size > 0) {
          await saveClipBlobInternal(blob, {
            source: 'instant',
            durationMs,
            hasAudio: audioInfoRef.current.hasAudio,
          });
        }
      } catch (e) {
        notify('err', errorText(e));
      } finally {
        savingRef.current = false;
        setBusy('');
        if (modeRef.current === 'instant' && streamRef.current) {
          try {
            createRecorder('instant');
          } catch (e) {
            notify('err', t(`Instant Replay konnte nicht fortgesetzt werden: ${errorText(e)}`, `Instant Replay could not resume: ${errorText(e)}`));
            setMode('idle');
            closeStream();
          }
        } else if (modeRef.current !== 'instant') {
          closeStream();
        }
      }
      return;
    }

    if (intent === 'save-manual') {
      try {
        if (chunks.length) {
          const blob = new Blob(chunks.map((c) => c.blob), { type: mime });
          await saveClipBlobInternal(blob, {
            source: 'manual',
            durationMs: durationMs || pendingDurationRef.current,
            hasAudio: audioInfoRef.current.hasAudio,
          });
        } else {
          notify('warn', t('Die Aufnahme enthielt keine Daten.', 'The recording contained no data.'));
        }
      } catch (e) {
        notify('err', errorText(e));
      } finally {
        savingRef.current = false;
        setBusy('');
        setMode('idle');
        autoGameRef.current = '';
        closeStream();
      }
      return;
    }

    // discard oder unerwartetes Ende
    setMode('idle');
    autoGameRef.current = '';
    closeStream();
    if (mode === 'instant' && intent === null) {
      notify('warn', t('Instant Replay wurde beendet (Quelle beendet oder abgebrochen).', 'Instant Replay ended (source ended or aborted).'));
    }
  }

  async function saveClipBlobInternal(
    blob: Blob,
    opts: {
      source: ClipSource;
      durationMs: number;
      name?: string;
      derivedFrom?: string;
      hasAudio?: boolean;
      width?: number;
      height?: number;
      fps?: number;
    },
    channel = 'nero:gaming:replay-clip-save',
  ): Promise<ClipRow | null> {
    const s = settingsRef.current;
    const defaultName =
      opts.source === 'instant'
        ? t('Instant Replay', 'Instant Replay')
        : opts.source === 'trim'
          ? t('Trim', 'Trim')
          : opts.source === 'screenshot'
            ? t('Screenshot', 'Screenshot')
            : t('Aufnahme', 'Recording');
    const stamp = new Date();
    const meta: ClipInput = {
      name: safeClipName(opts.name || `${defaultName} ${stamp.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`),
      durationMs: Math.max(0, Math.round(opts.durationMs)),
      width: opts.width ?? (dimensionsRef.current.width || undefined),
      height: opts.height ?? (dimensionsRef.current.height || undefined),
      fps: opts.fps ?? s.fps,
      mimeType: blob.type || recorderMimeRef.current || 'video/webm',
      hasAudio: opts.hasAudio ?? audioInfoRef.current.hasAudio,
      microphone: audioInfoRef.current.microphone,
      systemAudio: audioInfoRef.current.systemAudio,
      source: opts.source,
      derivedFrom: opts.derivedFrom,
      tags: [],
      favorite: false,
      game: autoGameRef.current || undefined,
    };
    const res = await gamingInvoke<{ ok: boolean; clip?: ClipRow; error?: string }>(channel, {
      bytes: await blob.arrayBuffer(),
      meta,
    });
    if (!res?.ok || !res.clip) throw new Error(res?.error || t('Speichern fehlgeschlagen.', 'Saving failed.'));
    await refreshClips();
    setSelectedClipId(res.clip.id);
    const last = { name: res.clip.name, at: res.clip.createdAt, duration: res.clip.durationMs };
    setLastClip(last);
    notify('ok', t(`Clip gespeichert: ${res.clip.name}`, `Clip saved: ${res.clip.name}`));
    return res.clip;
  }

  async function saveInstantClip() {
    if (modeRef.current !== 'instant' || !recorderRef.current) {
      notify('warn', t('Instant Replay ist nicht aktiv.', 'Instant Replay is not armed.'));
      return;
    }
    if (savingRef.current) return;
    const activeMs = Date.now() - segmentStartRef.current;
    const bufMs = settingsRef.current.bufferSeconds * 1000;
    const prev = previousSegmentRef.current;
    if (!prev && activeMs < 700) {
      notify('warn', t('Noch keine Daten für einen Clip im Puffer.', 'Not enough buffered data for a clip yet.'));
      return;
    }
    if (prev && Math.abs(prev.durationMs - bufMs) < Math.abs(activeMs - bufMs)) {
      savingRef.current = true;
      setBusy('save');
      try {
        await saveClipBlobInternal(prev.blob, {
          source: 'instant',
          durationMs: prev.durationMs,
          hasAudio: prev.hasAudio,
        });
      } catch (e) {
        notify('err', errorText(e));
      } finally {
        savingRef.current = false;
        setBusy('');
      }
      return;
    }
    savingRef.current = true;
    setBusy('save');
    stopIntentRef.current = 'save-instant-active';
    try {
      recorderRef.current.stop();
    } catch (e) {
      savingRef.current = false;
      setBusy('');
      stopIntentRef.current = null;
      notify('err', errorText(e));
    }
  }

  async function takeScreenshot() {
    if (savingRef.current) return;
    savingRef.current = true;
    setBusy('screenshot');
    const wasIdle = modeRef.current === 'idle';
    try {
      if (!streamRef.current) await openStream();
      for (let i = 0; i < 25; i++) {
        const v = videoRef.current;
        if (v && v.videoWidth > 0 && v.videoHeight > 0) break;
        await new Promise<void>((resolve) => setTimeout(resolve, 100));
      }
      const video = videoRef.current;
      const w = video?.videoWidth || dimensionsRef.current.width;
      const h = video?.videoHeight || dimensionsRef.current.height;
      if (!video || !w || !h) throw new Error(t('Noch kein Videobild verfügbar.', 'No video frame available yet.'));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) throw new Error('Canvas nicht verfügbar.');
      ctx2d.drawImage(video, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
      if (!blob) throw new Error('Screenshot konnte nicht erzeugt werden.');
      const meta: ClipInput = {
        name: `Screenshot ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`,
        durationMs: 0,
        width: w,
        height: h,
        fps: 0,
        mimeType: 'image/png',
        hasAudio: false,
        source: 'screenshot',
        tags: [],
        favorite: false,
        game: autoGameRef.current || undefined,
      };
      const res = await gamingInvoke<{ ok: boolean; clip?: ClipRow; error?: string }>('nero:gaming:replay-screenshot-save', {
        bytes: await blob.arrayBuffer(),
        meta,
      });
      if (!res?.ok || !res.clip) throw new Error(res?.error || 'Screenshot konnte nicht gespeichert werden.');
      await refreshClips();
      setSelectedClipId(res.clip.id);
      notify('ok', t('Screenshot gespeichert.', 'Screenshot saved.'));
    } catch (e) {
      notify('err', errorText(e));
    } finally {
      savingRef.current = false;
      setBusy('');
      if (wasIdle && modeRef.current === 'idle') closeStream();
    }
  }

  /* ------------------------- Clip-Vorschau und Bearbeitung ------------------------- */

  async function selectClip(clip: ClipRow) {
    setSelectedClipId(clip.id);
    setDraft({ name: clip.name, tags: (clip.tags || []).join(', '), game: clip.game || '', note: clip.note || '' });
    setTrimStart(0);
    const dur = clip.durationMs / 1000;
    setTrimEnd(Math.max(0.5, dur));
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = '';
    }
    setPreviewUrl('');
    setPreviewLoading(true);
    try {
      const res = await gamingInvoke<{ ok: boolean; bytes?: unknown; mimeType?: string; error?: string }>('nero:gaming:replay-clip-read', {
        id: clip.id,
      });
      if (selectedClipIdRef.current !== clip.id && clipsRef.current.find((c) => c.id === clip.id)) {
        // Auswahl kann sich in der Zwischenzeit geändert haben
      }
      if (!res?.ok || !res.bytes) throw new Error(res?.error || 'Clip konnte nicht gelesen werden.');
      const blob = bytesToBlob(res.bytes, res.mimeType || clip.mimeType || (clip.type === 'screenshot' ? 'image/png' : 'video/webm'));
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
    } catch (e) {
      notify('err', t(`Vorschau fehlgeschlagen: ${errorText(e)}`, `Preview failed: ${errorText(e)}`));
    } finally {
      setPreviewLoading(false);
    }
  }

  const selectedClipIdRef = useRef<string | null>(null);
  selectedClipIdRef.current = selectedClipId;

  async function updateClip(id: string, patch: Partial<ClipMeta>) {
    try {
      const res = await gamingInvoke<{ ok: boolean; clip?: ClipRow; error?: string }>('nero:gaming:replay-clip-update', { id, patch });
      if (!res?.ok) throw new Error(res?.error || 'Aktualisieren fehlgeschlagen.');
      await refreshClips();
      if (res.clip && selectedClipIdRef.current === id) {
        setDraft({ name: res.clip.name, tags: (res.clip.tags || []).join(', '), game: res.clip.game || '', note: res.clip.note || '' });
      }
      return true;
    } catch (e) {
      notify('err', t(`Clip konnte nicht aktualisiert werden: ${errorText(e)}`, `Could not update clip: ${errorText(e)}`));
      return false;
    }
  }

  async function saveMetadata() {
    if (!selectedClip) return;
    const name = draft.name.trim();
    if (!name) {
      notify('warn', t('Name darf nicht leer sein.', 'Name must not be empty.'));
      return;
    }
    const tags = draft.tags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = await updateClip(selectedClip.id, {
      name: safeClipName(name),
      tags,
      game: draft.game.trim(),
      note: draft.note.trim(),
    });
    if (ok) notify('ok', t('Clip-Details gespeichert.', 'Clip details saved.'));
  }

  async function exportClip(clip: ClipRow) {
    try {
      const res = await gamingInvoke<{ ok: boolean; path?: string; cancelled?: boolean; error?: string }>('nero:gaming:replay-clip-export', { id: clip.id });
      if (res?.cancelled) return;
      if (!res?.ok) throw new Error(res?.error || 'Export fehlgeschlagen.');
      notify('ok', t(`Exportiert nach: ${res.path}`, `Exported to: ${res.path}`));
    } catch (e) {
      notify('err', errorText(e));
    }
  }

  async function confirmDelete() {
    const clip = deletePending;
    if (!clip) return;
    setDeletePending(null);
    try {
      const res = await gamingInvoke<{ ok: boolean; error?: string }>('nero:gaming:replay-clip-delete', { id: clip.id });
      if (!res?.ok) throw new Error(res?.error || 'Löschen fehlgeschlagen.');
      if (selectedClipIdRef.current === clip.id) {
        setSelectedClipId(null);
        if (previewUrlRef.current) {
          URL.revokeObjectURL(previewUrlRef.current);
          previewUrlRef.current = '';
        }
        setPreviewUrl('');
      }
      await refreshClips();
      notify('ok', t('Clip in den Papierkorb verschoben.', 'Clip moved to the recycle bin.'));
    } catch (e) {
      notify('err', errorText(e));
    }
  }

  async function trimSelected() {
    const clip = selectedClip;
    if (!clip || clip.type !== 'video') return;
    if (savingRef.current) return;
    const dur = clip.durationMs / 1000;
    const check = validateTrimRange(dur, trimStart, trimEnd);
    if (!check.ok) {
      notify('warn', check.error || t('Ungültiger Trim-Bereich.', 'Invalid trim range.'));
      return;
    }
    savingRef.current = true;
    setBusy('trim');
    setTrimProgress(0);
    let video: HTMLVideoElement | null = null;
    let url = '';
    try {
      let blob: Blob;
      if (previewUrl) {
        const res = await fetch(previewUrl);
        blob = await res.blob();
      } else {
        const res = await gamingInvoke<{ ok: boolean; bytes?: unknown; mimeType?: string; error?: string }>('nero:gaming:replay-clip-read', {
          id: clip.id,
        });
        if (!res?.ok || !res.bytes) throw new Error(res?.error || 'Clip konnte nicht gelesen werden.');
        blob = bytesToBlob(res.bytes, res.mimeType || clip.mimeType || 'video/webm');
      }
      url = URL.createObjectURL(blob);
      video = document.createElement('video');
      video.src = url;
      video.preload = 'auto';
      video.playsInline = true;
      video.style.position = 'fixed';
      video.style.left = '-9999px';
      video.style.width = '2px';
      video.style.height = '2px';
      document.body.appendChild(video);
      await new Promise<void>((resolve, reject) => {
        const to = window.setTimeout(() => reject(new Error(t('Video konnte nicht geladen werden.', 'Video could not be loaded.'))), 12000);
        video!.onloadedmetadata = () => {
          window.clearTimeout(to);
          resolve();
        };
        video!.onerror = () => {
          window.clearTimeout(to);
          reject(new Error(t('Video konnte nicht geladen werden.', 'Video could not be loaded.')));
        };
      });
      const capture = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
      if (!capture) throw new Error(t('Dieser Chromium-Build unterstützt captureStream nicht.', 'This Chromium build does not support captureStream.'));
      const mime = pickMimeType(settingsRef.current.encoderPreference) || 'video/webm';
      const rec = new MediaRecorder(capture, {
        mimeType: mime,
        videoBitsPerSecond: Math.round(effectiveVideoBitrate(settingsRef.current.bitrateMbps, settingsRef.current.quality) * 1_000_000),
        audioBitsPerSecond: 192_000,
      });
      const out: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) out.push(ev.data);
      };
      const done = new Promise<Blob>((resolve, reject) => {
        rec.onstop = () => resolve(new Blob(out, { type: mime }));
        rec.onerror = () => reject(new Error(t('Trimmen fehlgeschlagen.', 'Trimming failed.')));
      });
      video.currentTime = check.start;
      await new Promise<void>((resolve) => {
        const to = window.setTimeout(resolve, 1500);
        video!.onseeked = () => {
          window.clearTimeout(to);
          resolve();
        };
      });
      rec.start(250);
      await video.play();
      await new Promise<void>((resolve) => {
        const tick = () => {
          if (!video) {
            resolve();
            return;
          }
          const cur = video.currentTime;
          setTrimProgress(Math.min(100, Math.max(0, ((cur - check.start) / check.length) * 100)));
          if (cur >= check.end - 0.02 || video.ended) {
            resolve();
            return;
          }
          requestAnimationFrame(tick);
        };
        tick();
      });
      video.pause();
      rec.stop();
      const outBlob = await done;
      if (!outBlob.size) throw new Error(t('Der getrimmte Clip enthält keine Daten.', 'The trimmed clip contains no data.'));
      await saveClipBlobInternal(
        outBlob,
        {
          source: 'trim',
          durationMs: check.length * 1000,
          name: `${clip.name} (Trim)`,
          derivedFrom: clip.id,
          hasAudio: clip.hasAudio,
          width: clip.width,
          height: clip.height,
          fps: clip.fps,
        },
        'nero:gaming:replay-clip-trim-save',
      );
    } catch (e) {
      notify('err', t(`Trimmen fehlgeschlagen: ${errorText(e)}`, `Trimming failed: ${errorText(e)}`));
    } finally {
      if (video) {
        try {
          video.pause();
          video.remove();
        } catch {
          /* ignore */
        }
      }
      if (url) URL.revokeObjectURL(url);
      savingRef.current = false;
      setBusy('');
      setTrimProgress(0);
    }
  }

  async function exportDiagnostics() {
    try {
      const diag = await collectGamingDiagnostics('neroreplay', 'NeroReplay', REPLAY_VERSION, lang, {
        settings: settingsRef.current,
        captureState: modeRef.current,
        selectedSourceId,
        sources: sources.map((s) => ({ id: s.id, name: s.name, type: s.type })),
        clips: clips.length,
        codecSupport,
        chosenMime: mimePreview,
      });
      const saved = await exportGamingJson(`NeroReplay-Diagnose_${nowStamp()}`, diag, 'Diagnose');
      if (!saved.cancelled) notify('ok', t('Diagnose exportiert.', 'Diagnostics exported.'));
    } catch (e) {
      notify('err', t(`Diagnose-Export fehlgeschlagen: ${errorText(e)}`, `Diagnostics export failed: ${errorText(e)}`));
    }
  }

  async function openFolder(which: 'Clips' | 'Screenshots') {
    try {
      const res = await gamingInvoke<{ ok: boolean; error?: string }>('nero:gaming:replay-open-folder', { folder: which });
      if (res && res.ok === false) throw new Error(res.error || 'Ordner konnte nicht geöffnet werden.');
    } catch (e) {
      notify('err', errorText(e));
    }
  }

  /* ------------------------- Effekte ------------------------- */

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await gamingInvoke<{ ok: boolean; settings?: ReplaySettings }>('nero:gaming:replay-settings-get');
        if (alive && res?.ok && res.settings) setSettings(normalizeSettings(res.settings));
      } catch (e) {
        logger.warn('Einstellungen konnten nicht geladen werden', e);
      } finally {
        if (alive) settingsLoadedRef.current = true;
      }
      await refreshClips().catch(() => undefined);
      try {
        const inf = await gamingInvoke<ReplayInfo>('nero:gaming:replay-info');
        if (alive) setInfo(inf);
      } catch {
        /* ignore */
      }
      const supported: string[] = [];
      try {
        if (typeof MediaRecorder !== 'undefined') {
          for (const m of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=h264,opus', 'video/webm']) {
            if (MediaRecorder.isTypeSupported(m)) supported.push(m);
          }
        }
      } catch {
        /* ignore */
      }
      if (alive) setCodecSupport(supported);
    })();
    void refreshSources();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (settingsLoadedRef.current && !hotkeysRequestedRef.current) {
      hotkeysRequestedRef.current = true;
      void registerHotkeys();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  useEffect(() => {
    const bridge = (window as unknown as { neroDesktop?: ElectronBridgeWithOn }).neroDesktop;
    const off = bridge?.on?.('nero:gaming:replay-hotkey', (data) => {
      const action = data && typeof data === 'object' ? String((data as { action?: string }).action || '') : '';
      if (action === 'toggle') actionsRef.current.toggle?.();
      else if (action === 'replay') actionsRef.current.replay?.();
      else if (action === 'screenshot') actionsRef.current.screenshot?.();
    });
    return () => {
      try {
        off?.();
      } catch {
        /* ignore */
      }
    };
  }, []);

  useEffect(() => {
    if (captureState === 'idle') {
      setElapsed(0);
      return;
    }
    const timer = window.setInterval(() => setElapsed(Math.max(0, (Date.now() - captureStartRef.current) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [captureState]);

  useEffect(() => {
    const stream = streamRef.current;
    for (const v of [videoRef.current, visibleVideoRef.current]) {
      if (!v) continue;
      if (stream && v.srcObject !== stream) {
        v.srcObject = stream;
        void v.play().catch(() => undefined);
      } else if (!stream && v.srcObject) {
        v.srcObject = null;
      }
    }
  }, [captureState, section, streamTick]);

  useEffect(() => {
    void publishGamingState({
      recording: captureState !== 'idle',
      instantReplay: captureState === 'instant',
      bufferSeconds: settings.bufferSeconds,
      lastClip: lastClip || undefined,
    });
  }, [captureState, settings.bufferSeconds, lastClip]);

  useEffect(() => {
    const games = settings.autoRecordGames;
    if (!settingsLoadedRef.current || !games.length) return;
    const timer = window.setInterval(() => actionsRef.current.watchGames?.(), 3000);
    return () => window.clearInterval(timer);
  }, [settings.autoRecordGames]);

  useEffect(() => {
    return () => {
      clearRotationTimer();
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
      } catch {
        /* ignore */
      }
      for (const s of rawStreamsRef.current) {
        for (const tr of s.getTracks()) {
          try {
            tr.stop();
          } catch {
            /* ignore */
          }
        }
      }
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  actionsRef.current = {
    toggle: () => {
      if (modeRef.current === 'manual') stopManual();
      else if (modeRef.current === 'idle') void startManual();
      else void saveInstantClip();
    },
    replay: () => {
      if (modeRef.current === 'instant') void saveInstantClip();
      else notify('warn', t('Instant Replay ist nicht aktiv.', 'Instant Replay is not armed.'));
    },
    screenshot: () => {
      void takeScreenshot();
    },
    stopAll: () => {
      if (modeRef.current === 'manual') stopManual();
      else if (modeRef.current === 'instant') disarmInstant();
    },
    watchGames: () => {
      void (async () => {
        const games = settingsRef.current.autoRecordGames;
        if (!games.length) return;
        if (savingRef.current) return;
        try {
          const res = await gamingInvoke<{ name: string; pid: number }[]>('nero:gaming:processes');
          if (!Array.isArray(res)) return;
          const match = res.find((p) => games.some((g) => g.toLowerCase() === String(p.name || '').toLowerCase()));
          if (modeRef.current === 'idle' && match) {
            autoStartRef.current(match.name);
          } else if (modeRef.current === 'instant' && autoGameRef.current && !match) {
            logger.info('Spiel beendet – Instant Replay wird deaktiviert');
            disarmInstant();
          }
        } catch {
          /* Prozessabfrage optional */
        }
      })();
    },
  };

  autoStartRef.current = async (game: string) => {
    if (modeRef.current !== 'idle' || savingRef.current) return;
    await armInstantInternal(game);
  };

  /* ------------------------- Ableitungen ------------------------- */

  const filteredClips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clips.filter((c) => {
      if (filter === 'favorites' && !c.favorite) return false;
      if (filter === 'videos' && c.type === 'screenshot') return false;
      if (filter === 'screenshots' && c.type !== 'screenshot') return false;
      if (!q) return true;
      return `${c.name} ${c.game || ''} ${(c.tags || []).join(' ')} ${c.source || ''}`.toLowerCase().includes(q);
    });
  }, [clips, filter, search]);

  const selectedSource = sources.find((s) => s.id === selectedSourceId) || null;
  const capturing = captureState !== 'idle';
  const estimatedBufferBytes = estimateClipBytes(settings.bitrateMbps, settings.bufferSeconds, 192);
  const maxBufferBytes = bufferMaxBytes(settings.bitrateMbps, settings.bufferSeconds);
  const currentMimeLabel = mimePreview || '—';
  const hotkeyEntries: { key: keyof ReplaySettings['hotkeys']; label: string }[] = [
    { key: 'toggle', label: t('Aufnahme starten/stoppen', 'Start/stop recording') },
    { key: 'replay', label: t('Instant Replay speichern', 'Save instant replay') },
    { key: 'screenshot', label: t('Screenshot', 'Screenshot') },
  ];

  const sections = [
    { id: 'overview', label: t('Übersicht', 'Overview'), icon: <Video size={15} /> },
    { id: 'capture', label: t('Aufnahme', 'Capture'), icon: <Circle size={15} /> },
    { id: 'clips', label: t('Clips', 'Clips'), icon: <Film size={15} />, badge: clips.length || undefined },
    { id: 'settings', label: t('Einstellungen', 'Settings'), icon: <SettingsIcon size={15} /> },
  ];

  const renderPreviewVideo = (visible: boolean) => (
    <video
      ref={visible ? visibleVideoRef : undefined}
      className={visible ? 'g-player replay-preview' : 'replay-hidden-video'}
      muted
      playsInline
      autoPlay
      aria-label={t('Live-Vorschau der Aufnahme', 'Live capture preview')}
    />
  );

  function renderMessage() {
    if (!message) return null;
    return (
      <div className={`replay-message replay-message-${message.kind}`}>
        <Notice tone={message.kind === 'ok' ? 'ok' : message.kind === 'warn' ? 'warn' : 'err'}>
          <span style={{ flex: 1 }}>{message.text}</span>
          <button type="button" className="g-btn ghost sm" onClick={() => setMessage(null)}>
            {t('Schließen', 'Dismiss')}
          </button>
        </Notice>
      </div>
    );
  }

  function renderSourcePickerModal() {
    return sourcePickerOpen ? (
      <Modal title={t('Aufnahmequelle wählen', 'Choose capture source')} onClose={() => setSourcePickerOpen(false)} wide>
        <div className="g-row g-between">
          <span className="g-muted g-small">
            {t('Bildschirme und Fenster werden lokal über Windows Graphics Capture / Chromium erfasst.', 'Screens and windows are captured locally via Windows Graphics Capture / Chromium.')}
          </span>
          <button type="button" className="g-btn sm" onClick={() => void refreshSources()} disabled={sourcesLoading}>
            {sourcesLoading ? <Loader2 size={13} className="replay-spin" /> : <RefreshCw size={13} />} {t('Aktualisieren', 'Refresh')}
          </button>
        </div>
        {sources.length === 0 ? (
          <EmptyState title={t('Keine Quellen gefunden', 'No sources found')} text={t('Starte die Quellensuche erneut.', 'Try loading sources again.')} />
        ) : (
          <div className="replay-source-grid">
            {sources.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`replay-source-card ${selectedSourceId === s.id ? 'selected' : ''}`}
                onClick={() => void selectSource(s.id)}
              >
                {s.thumbnail ? <img src={s.thumbnail} alt="" /> : <div className="replay-source-placeholder"><Monitor size={22} /></div>}
                <span className="replay-source-name">{s.name}</span>
                <span className={`g-pill ${s.type === 'screen' ? 'tone-accent' : ''}`}>
                  {s.type === 'screen' ? t('Bildschirm', 'Screen') : t('Fenster', 'Window')}
                </span>
              </button>
            ))}
          </div>
        )}
      </Modal>
    ) : null;
  }

  function renderDeleteModal() {
    return deletePending ? (
      <Modal title={t('Clip löschen?', 'Delete clip?')} onClose={() => setDeletePending(null)}>
        <p className="g-muted">
          {t(
            `„${deletePending.name}“ wird in den Windows-Papierkorb verschoben und aus der Clip-Liste entfernt.`,
            `“${deletePending.name}” will be moved to the Windows recycle bin and removed from the clip list.`,
          )}
        </p>
        <div className="g-row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="g-btn ghost" onClick={() => setDeletePending(null)}>
            {t('Abbrechen', 'Cancel')}
          </button>
          <button type="button" className="g-btn danger" onClick={() => void confirmDelete()}>
            <Trash2 size={14} /> {t('In Papierkorb', 'Move to recycle bin')}
          </button>
        </div>
      </Modal>
    ) : null;
  }

  function renderOverview() {
    return (
      <>
        <PageHead
          kicker="NERO GAMING"
          title="NeroReplay"
          description={t(
            'Bildschirm- und Spielaufnahmen, Instant Replay mit konfigurierbarem Puffer, Screenshots und Clip-Verwaltung – lokal auf deinem PC.',
            'Screen and game capture, instant replay with configurable buffer, screenshots and clip management – local on your PC.',
          )}
          actions={
            <>
              {captureState === 'idle' && (
                <>
                  <button type="button" className="g-btn primary" onClick={() => void startManual()} disabled={busy !== ''}>
                    {busy === 'start' ? <Loader2 size={14} className="replay-spin" /> : <Circle size={14} />} {t('Aufnahme starten', 'Start recording')}
                  </button>
                  <button type="button" className="g-btn" onClick={() => void armInstant()} disabled={busy !== ''}>
                    <RefreshCw size={14} /> {t('Instant Replay aktivieren', 'Arm instant replay')}
                  </button>
                </>
              )}
              {captureState === 'manual' && (
                <button type="button" className="g-btn danger" onClick={stopManual} disabled={busy !== ''}>
                  <Square size={14} /> {t('Aufnahme stoppen', 'Stop recording')}
                </button>
              )}
              {captureState === 'instant' && (
                <>
                  <button type="button" className="g-btn primary" onClick={() => void saveInstantClip()} disabled={busy !== ''}>
                    <Save size={14} /> {t('Clip speichern', 'Save clip')}
                  </button>
                  <button type="button" className="g-btn danger" onClick={disarmInstant} disabled={busy !== ''}>
                    <Square size={14} /> {t('Instant Replay aus', 'Disarm instant replay')}
                  </button>
                </>
              )}
              <button type="button" className="g-btn" onClick={() => void takeScreenshot()} disabled={busy !== ''}>
                <Camera size={14} /> {t('Screenshot', 'Screenshot')}
              </button>
            </>
          }
        />
        {renderMessage()}
        <div className="g-grid g-grid-4">
          <MetricCard
            label={t('Status', 'Status')}
            value={captureState === 'manual' ? t('Aufnahme', 'Recording') : captureState === 'instant' ? 'Instant Replay' : t('Bereit', 'Idle')}
            sub={
              captureState === 'idle'
                ? t('Keine Aufnahme aktiv', 'No capture active')
                : `${t('Läuft seit', 'Running for')} ${formatClock(elapsed)}`
            }
            tone={captureState === 'manual' ? 'err' : captureState === 'instant' ? 'accent' : 'default'}
          />
          <MetricCard
            label={t('Puffergröße', 'Buffer')}
            value={settings.bufferSeconds}
            unit="s"
            sub={`${t('Belegt', 'Used')}: ${formatBytesShort(bufferBytes)} · max. ${formatBytesShort(maxBufferBytes)}`}
            tone="accent"
          />
          <MetricCard
            label={t('Clips', 'Clips')}
            value={clips.length}
            sub={lastClip ? `${t('Zuletzt', 'Latest')}: ${lastClip.name}` : t('Noch keine Aufnahme gespeichert', 'No recording saved yet')}
          />
          <MetricCard
            label={t('Quelle', 'Source')}
            value={selectedSource ? (selectedSource.type === 'screen' ? t('Bildschirm', 'Screen') : t('Fenster', 'Window')) : '—'}
            sub={selectedSource?.name || t('Keine Quelle gewählt', 'No source selected')}
          />
        </div>
        {selectedSource && (
          <div className={`replay-status-banner ${capturing ? 'live' : ''}`}>
            <span className={`replay-rec-dot ${capturing ? 'on' : ''}`} />
            <span>
              {captureState === 'manual'
                ? t('Manuelle Aufnahme läuft – alle Chunks werden bis zum Stoppen gesammelt.', 'Manual recording is running – all chunks are collected until stopped.')
                : captureState === 'instant'
                  ? t(
                      'Instant Replay ist scharfgeschaltet. Der Puffer rotiert alle ' + settings.bufferSeconds + ' s; Speichern legt das letzte vollständige Puffersegment (oder die laufende Aufnahme) als WebM ab.',
                      'Instant Replay is armed. The buffer rotates every ' + settings.bufferSeconds + ' s; saving writes the latest complete buffer segment (or the active recording) as WebM.',
                    )
                  : t('Bereit. Wähle eine Quelle und starte eine Aufnahme oder aktiviere Instant Replay.', 'Ready. Choose a source and start a recording or arm Instant Replay.')}
            </span>
          </div>
        )}
        <div className="g-grid replay-two-col">
          <Panel
            title={t('Live-Vorschau', 'Live preview')}
            hint={selectedSource ? `${selectedSource.name} · ${currentMimeLabel}` : t('Keine Quelle ausgewählt', 'No source selected')}
            actions={
              <button type="button" className="g-btn sm" onClick={() => void refreshSources(true)} disabled={capturing}>
                <Monitor size={13} /> {t('Quelle wählen', 'Choose source')}
              </button>
            }
          >
            <div className="replay-video-wrap">
              {renderPreviewVideo(true)}
              {!streamRef.current && (
                <div className="replay-video-overlay">
                  {selectedSource?.thumbnail ? (
                    <img src={selectedSource.thumbnail} alt="" className="replay-idle-thumb" />
                  ) : (
                    <Monitor size={34} />
                  )}
                  <strong>{selectedSource?.name || t('Keine Quelle gewählt', 'No source selected')}</strong>
                  <span className="g-muted g-small">
                    {t('Die Live-Vorschau erscheint, sobald eine Aufnahme oder Instant Replay läuft.', 'The live preview appears once recording or Instant Replay is active.')}
                  </span>
                </div>
              )}
            </div>
          </Panel>
          <Panel
            title={t('Letzte Clips', 'Recent clips')}
            actions={
              <button type="button" className="g-btn ghost sm" onClick={() => setSection('clips')}>
                <Film size={13} /> {t('Alle Clips', 'All clips')}
              </button>
            }
          >
            {clips.length === 0 ? (
              <EmptyState title={t('Noch keine Clips', 'No clips yet')} text={t('Starte eine Aufnahme oder einen Screenshot.', 'Start a recording or take a screenshot.')} />
            ) : (
              <div className="g-list">
                {clips.slice(0, 5).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="g-list-row replay-clip-row"
                    onClick={() => {
                      setSection('clips');
                      void selectClip(c);
                    }}
                  >
                    {c.type === 'screenshot' ? <Camera size={16} /> : <Film size={16} />}
                    <span className="replay-clip-row-main">
                      <strong>{c.name}</strong>
                      <span className="g-muted g-small">
                        {formatLocalTime(c.createdAt)} · {c.type === 'screenshot' ? 'PNG' : formatClock(c.durationMs / 1000)} · {formatBytesShort(c.size)}
                      </span>
                    </span>
                    {c.favorite && <Star size={13} fill="currentColor" />}
                  </button>
                ))}
              </div>
            )}
            <div className="g-divider" />
            <div className="g-row g-between g-small g-muted">
              <span>
                <HardDrive size={12} /> {formatBytesShort(clips.reduce((a, c) => a + (c.size || 0), 0))} {t('gesamt', 'total')}
              </span>
              <button type="button" className="g-btn ghost sm" onClick={() => void openFolder('Clips')}>
                <FolderOpen size={13} /> {t('Clips-Ordner', 'Clips folder')}
              </button>
            </div>
          </Panel>
        </div>
        <Panel
          title={t('So funktioniert Instant Replay', 'How instant replay works')}
          hint={t('Transparente Aufnahme – nie ohne sichtbaren Status oder ausdrückliche Aktivierung.', 'Transparent capture – never without a visible state or explicit activation.')}
        >
          <div className="g-grid g-grid-3">
            <div className="g-col">
              <div className="g-section-title"><Circle size={13} /> {t('Puffer', 'Buffer')}</div>
              <p className="g-muted g-small">
                {t(
                  'Die Aufnahme läuft in Segmenten von der gewählten Pufferlänge. Der Speicher bleibt dadurch begrenzt. Speichern verwendet das letzte vollständige Segment; läuft das aktuelle Segment bereits länger als die Hälfte des Puffers, wird dieses gespeichert.',
                  'Capture runs in segments of the selected buffer length, keeping memory bounded. Saving uses the latest complete segment; if the active segment is already longer than half the buffer, that segment is saved.',
                )}
              </p>
            </div>
            <div className="g-col">
              <div className="g-section-title"><Video size={13} /> {t('Format & Encoder', 'Format & encoder')}</div>
              <p className="g-muted g-small">
                {t(
                  'Gespeichert wird WebM über die Chromium-MediaRecorder-Pipeline. Welcher Hardware-Encoder (NVENC/AMF/QSV) intern genutzt wird, ist über diese Schnittstelle nicht garantiert steuerbar; die Encoder-Auswahl ist eine Präferenz.',
                  'Clips are saved as WebM through the Chromium MediaRecorder pipeline. The actual hardware encoder (NVENC/AMF/QSV) is not guaranteed via this API; the encoder choice is a preference.',
                )}
              </p>
              <div className="g-row g-small g-muted">
                {codecSupport.length ? codecSupport.map((m) => <span key={m} className="g-pill">{m.replace('video/webm;codecs=', '')}</span>) : <span>{t('Codec-Prüfung nicht verfügbar', 'Codec check unavailable')}</span>}
              </div>
            </div>
            <div className="g-col">
              <div className="g-section-title"><Scissors size={13} /> {t('Trimmen', 'Trimming')}</div>
              <p className="g-muted g-small">
                {t(
                  'Trimmen ist ein Echtzeit-Reencode über die Video-Wiedergabe (WebM, Qualitätsverlust möglich, Dauer entspricht der Clip-Länge). Der Ton wird nur übernommen, wenn der Browser eine Audiospur der Wiedergabe bereitstellt.',
                  'Trimming is a real-time re-encode during playback (WebM, quality loss possible, takes clip length). Audio is only kept if the browser exposes an audio track of the playback.',
                )}
              </p>
            </div>
          </div>
        </Panel>
      </>
    );
  }

  function renderCapture() {
    return (
      <>
        <PageHead
          kicker="NERO GAMING"
          title={t('Aufnahme & Instant Replay', 'Capture & Instant Replay')}
          description={t(
            'Quelle, Qualität und Puffer festlegen und aufnehmen. Einstellungen wirken auf die nächste Aufnahme; speichere sie in den Einstellungen dauerhaft.',
            'Choose source, quality and buffer and start capturing. Settings apply to the next capture; persist them in Settings.',
          )}
          actions={
            <>
              {captureState === 'idle' && (
                <>
                  <button type="button" className="g-btn primary" onClick={() => void startManual()} disabled={busy !== '' || dirty}>
                    <Circle size={14} /> {t('Aufnahme starten', 'Start recording')}
                  </button>
                  <button type="button" className="g-btn" onClick={() => void armInstant()} disabled={busy !== '' || dirty}>
                    <RefreshCw size={14} /> {t('Instant Replay aktivieren', 'Arm instant replay')}
                  </button>
                </>
              )}
              {captureState === 'manual' && (
                <button type="button" className="g-btn danger" onClick={stopManual} disabled={busy !== ''}>
                  <Square size={14} /> {t('Stoppen', 'Stop')}
                </button>
              )}
              {captureState === 'instant' && (
                <>
                  <button type="button" className="g-btn primary" onClick={() => void saveInstantClip()} disabled={busy !== ''}>
                    <Save size={14} /> {t('Clip speichern', 'Save clip')}
                  </button>
                  <button type="button" className="g-btn danger" onClick={disarmInstant} disabled={busy !== ''}>
                    <Square size={14} /> {t('Deaktivieren', 'Disarm')}
                  </button>
                </>
              )}
              <button type="button" className="g-btn" onClick={() => void takeScreenshot()} disabled={busy !== ''}>
                <Camera size={14} /> {t('Screenshot', 'Screenshot')}
              </button>
            </>
          }
        />
        {renderMessage()}
        {dirty && (
          <Notice tone="warn">
            {t('Ungespeicherte Einstellungen. Aufnahme verwendet die aktuellen Werte; dauerhaft speichern unter Einstellungen.', 'Unsaved settings. Capture uses current values; save them under Settings.')}{' '}
            <button type="button" className="g-btn sm" onClick={() => void saveSettings()}>{t('Jetzt speichern', 'Save now')}</button>
          </Notice>
        )}
        <div className="g-grid replay-two-col">
          <Panel title={t('Vorschau', 'Preview')} hint={selectedSource?.name || t('Keine Quelle', 'No source')}>
            <div className="replay-video-wrap">
              {renderPreviewVideo(true)}
              {!streamRef.current && (
                <div className="replay-video-overlay">
                  {selectedSource?.thumbnail ? <img src={selectedSource.thumbnail} alt="" className="replay-idle-thumb" /> : <Monitor size={34} />}
                  <strong>{selectedSource?.name || t('Keine Quelle gewählt', 'No source selected')}</strong>
                  <button type="button" className="g-btn sm" onClick={() => void refreshSources(true)}>
                    <Monitor size={13} /> {t('Quelle wählen', 'Choose source')}
                  </button>
                </div>
              )}
            </div>
            <div className="g-row g-between" style={{ marginTop: 10 }}>
              <span className="g-small g-muted">
                {t('Läuft', 'Elapsed')}: <strong className="g-mono">{formatClock(elapsed)}</strong> · {currentMimeLabel}
              </span>
              <button type="button" className="g-btn sm" onClick={() => void refreshSources(true)} disabled={capturing}>
                <RefreshCw size={13} /> {t('Quelle wechseln', 'Change source')}
              </button>
            </div>
          </Panel>
          <Panel title={t('Aufnahme-Einstellungen', 'Capture settings')} hint={t('Gelten für die nächste Aufnahme', 'Apply to the next capture')}>
            <div className="g-grid g-grid-2">
              <label className="g-label">
                {t('Puffer (Sekunden)', 'Buffer (seconds)')}
                <div className="g-row">
                  {BUFFER_PRESETS.map((b) => (
                    <button key={b} type="button" className={`g-btn sm ${settings.bufferSeconds === b ? 'active' : ''}`} onClick={() => patchSettings({ bufferSeconds: b })}>
                      {b}s
                    </button>
                  ))}
                </div>
                <input
                  className="g-input"
                  type="number"
                  min={5}
                  max={600}
                  value={settings.bufferSeconds}
                  onChange={(e) => patchSettings({ bufferSeconds: Number(e.target.value) || 30 })}
                  aria-label={t('Eigene Pufferlänge', 'Custom buffer length')}
                />
              </label>
              <label className="g-label">
                {t('Auflösung', 'Resolution')}
                <select className="g-select" value={settings.resolution} onChange={(e) => patchSettings({ resolution: e.target.value as ReplaySettings['resolution'] })}>
                  <option value="720p">1280 × 720</option>
                  <option value="1080p">1920 × 1080</option>
                  <option value="native">{t('Nativ (Quelle)', 'Native (source)')}</option>
                </select>
              </label>
              <label className="g-label">
                {t('Bildrate', 'Frame rate')}
                <select className="g-select" value={settings.fps} onChange={(e) => patchSettings({ fps: Number(e.target.value) as ReplaySettings['fps'] })}>
                  <option value={15}>15 FPS</option>
                  <option value={30}>30 FPS</option>
                  <option value={60}>60 FPS</option>
                </select>
              </label>
              <label className="g-label">
                {t('Bitrate (Mbit/s)', 'Bitrate (Mbit/s)')}
                <input
                  className="g-input"
                  type="number"
                  min={2}
                  max={50}
                  step={0.5}
                  value={settings.bitrateMbps}
                  onChange={(e) => patchSettings({ bitrateMbps: Number(e.target.value) || 8 })}
                />
              </label>
              <label className="g-label">
                {t('Encoder-Präferenz', 'Encoder preference')}
                <select
                  className="g-select"
                  value={settings.encoderPreference}
                  onChange={(e) => patchSettings({ encoderPreference: e.target.value as ReplaySettings['encoderPreference'] })}
                >
                  <option value="auto">{t('Automatisch', 'Automatic')}</option>
                  <option value="vp9">VP9 (WebM)</option>
                  <option value="vp8">VP8 (WebM)</option>
                  <option value="h264">H.264 (WebM, Präferenz)</option>
                </select>
              </label>
              <label className="g-label">
                {t('Qualität', 'Quality')}
                <select className="g-select" value={settings.quality} onChange={(e) => patchSettings({ quality: e.target.value as ReplaySettings['quality'] })}>
                  <option value="low">{t('Kompakt', 'Compact')}</option>
                  <option value="balanced">{t('Ausgewogen', 'Balanced')}</option>
                  <option value="high">{t('Hohe Qualität', 'High quality')}</option>
                </select>
              </label>
            </div>
            <div className="g-row" style={{ marginTop: 10 }}>
              <label className="replay-check">
                <input type="checkbox" checked={settings.systemAudio} onChange={(e) => patchSettings({ systemAudio: e.target.checked })} />
                <Volume2 size={14} /> {t('Systemaudio (Loopback)', 'System audio (loopback)')}
              </label>
              <label className="replay-check">
                <input type="checkbox" checked={settings.mic} onChange={(e) => patchSettings({ mic: e.target.checked })} />
                <Mic size={14} /> {t('Mikrofon', 'Microphone')}
              </label>
            </div>
            <div className="g-code" style={{ marginTop: 10 }}>
              {t('Geschätzte Puffergröße', 'Estimated buffer size')}: {formatBytesShort(estimatedBufferBytes)} · {t('Speichergrenze', 'Memory cap')}: {formatBytesShort(maxBufferBytes)} · {t('Quelle', 'Source')}: {selectedSource?.name || '—'}
            </div>
          </Panel>
        </div>
        <Panel
          title={t('Spielerkennung & automatische Aufnahme', 'Game detection & automatic capture')}
          hint={t('Nur ausdrücklich konfigurierte Prozessnamen; keine heimliche Aufnahme.', 'Only explicitly configured process names; no hidden recording.')}
        >
          <div className="g-grid g-grid-2">
            <label className="g-label">
              {t('Spiele-Prozesse (kommagetrennt, z. B. game, Game-Win64-Shipping)', 'Game processes (comma-separated, e.g. game, Game-Win64-Shipping)')}
              <input
                className="g-input"
                value={settings.autoRecordGames.join(', ')}
                placeholder="Game-Win64-Shipping, cs2"
                onChange={(e) =>
                  patchSettings({
                    autoRecordGames: e.target.value
                      .split(',')
                      .map((s) => s.trim().replace(/\.exe$/i, ''))
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <div className="g-col g-small g-muted">
              <span>
                {t(
                  'Wenn ein konfigurierter Prozess läuft und keine Aufnahme aktiv ist, aktiviert NeroReplay Instant Replay sichtbar. Endet der Prozess, wird es wieder deaktiviert. Es wird kein Spielprozess verändert oder injiziert.',
                  'When a configured process runs and no capture is active, NeroReplay visibly arms Instant Replay. When it ends, it disarms. Game processes are never modified or injected.',
                )}
              </span>
              <span>
                {t('Aktiv', 'Armed')}: <strong>{autoGameRef.current || '—'}</strong>
              </span>
            </div>
          </div>
        </Panel>
      </>
    );
  }

  function renderClips() {
    return (
      <>
        <PageHead
          kicker="NERO GAMING"
          title={t('Clips & Timeline', 'Clips & timeline')}
          description={t(
            'Aufnahmen, Instant-Replay-Clips und Screenshots verwalten, ansehen, trimmen und exportieren.',
            'Manage, view, trim and export recordings, instant replay clips and screenshots.',
          )}
          actions={
            <>
              <button type="button" className="g-btn sm" onClick={() => void refreshClips()}>
                <RefreshCw size={13} /> {t('Aktualisieren', 'Refresh')}
              </button>
              <button type="button" className="g-btn sm" onClick={() => void openFolder('Clips')}>
                <FolderOpen size={13} /> {t('Clips-Ordner', 'Clips folder')}
              </button>
              <button type="button" className="g-btn sm" onClick={() => void openFolder('Screenshots')}>
                <Camera size={13} /> {t('Screenshots', 'Screenshots')}
              </button>
            </>
          }
        />
        {renderMessage()}
        <Panel>
          <div className="g-row g-between">
            <div className="g-tabs">
              {(['all', 'videos', 'screenshots', 'favorites'] as const).map((f) => (
                <button key={f} type="button" className={`g-tab ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
                  {f === 'all'
                    ? t('Alle', 'All')
                    : f === 'videos'
                      ? t('Videos', 'Videos')
                      : f === 'screenshots'
                        ? t('Screenshots', 'Screenshots')
                        : t('Favoriten', 'Favorites')}
                </button>
              ))}
            </div>
            <input
              className="g-input replay-search"
              placeholder={t('Clips durchsuchen (Name, Spiel, Tag) …', 'Search clips (name, game, tag) …')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </Panel>
        <div className="g-grid replay-clips-layout">
          <Panel title={`${t('Aufnahmeverlauf', 'Capture history')} (${filteredClips.length})`} hint={t('Neueste zuerst', 'Newest first')}>
            {filteredClips.length === 0 ? (
              <EmptyState
                title={clips.length === 0 ? t('Noch keine Clips', 'No clips yet') : t('Keine Treffer', 'No matches')}
                text={clips.length === 0 ? t('Starte eine Aufnahme im Bereich Aufnahme.', 'Start a capture in the Capture section.') : t('Filter oder Suche anpassen.', 'Adjust filter or search.')}
              />
            ) : (
              <div className="replay-timeline">
                {filteredClips.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`replay-clip-card ${selectedClipId === c.id ? 'selected' : ''}`}
                    onClick={() => void selectClip(c)}
                  >
                    <span className="replay-clip-icon">{c.type === 'screenshot' ? <Camera size={17} /> : <Film size={17} />}</span>
                    <span className="replay-clip-info">
                      <strong>{c.name}</strong>
                      <span className="g-muted g-small">
                        {formatLocalTime(c.createdAt)} · {c.type === 'screenshot' ? 'PNG' : formatClock(c.durationMs / 1000)} · {formatBytesShort(c.size)}
                        {c.game ? ` · ${c.game}` : ''}
                      </span>
                      <span className="g-row" style={{ gap: 4 }}>
                        <span className="g-pill">{sourceLabel(c.source)}</span>
                        {(c.tags || []).slice(0, 3).map((tag) => (
                          <span key={tag} className="g-pill"><Tag size={10} /> {tag}</span>
                        ))}
                        {!c.exists && <span className="g-pill tone-err">{t('Datei fehlt', 'File missing')}</span>}
                      </span>
                    </span>
                    {c.favorite && <Star size={14} fill="currentColor" className="replay-fav" />}
                  </button>
                ))}
              </div>
            )}
          </Panel>
          <Panel
            title={selectedClip ? selectedClip.name : t('Clip-Details', 'Clip details')}
            hint={selectedClip ? `${formatLocalTime(selectedClip.createdAt)} · ${formatBytesShort(selectedClip.size)}` : t('Wähle einen Clip aus der Liste', 'Select a clip from the list')}
          >
            {!selectedClip ? (
              <EmptyState title={t('Kein Clip ausgewählt', 'No clip selected')} text={t('Klicke links auf einen Clip, um Vorschau, Details und Trimmen zu öffnen.', 'Click a clip on the left to open preview, details and trimming.')} />
            ) : (
              <div className="g-col">
                <div className="replay-preview-box">
                  {previewLoading ? (
                    <div className="replay-preview-loading"><Loader2 size={22} className="replay-spin" /> {t('Vorschau wird geladen …', 'Loading preview …')}</div>
                  ) : previewUrl ? (
                    selectedClip.type === 'screenshot' ? (
                      <img src={previewUrl} alt={selectedClip.name} className="replay-screenshot-preview" />
                    ) : (
                      <video key={previewUrl} src={previewUrl} controls className="g-player replay-preview" />
                    )
                  ) : (
                    <EmptyState title={t('Keine Vorschau verfügbar', 'No preview available')} />
                  )}
                </div>
                <div className="replay-detail-grid">
                  <label className="g-label">
                    {t('Name', 'Name')}
                    <input className="g-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </label>
                  <label className="g-label">
                    {t('Spiel', 'Game')}
                    <input className="g-input" value={draft.game} placeholder={t('z. B. Shooter', 'e.g. Shooter')} onChange={(e) => setDraft({ ...draft, game: e.target.value })} />
                  </label>
                  <label className="g-label">
                    {t('Tags (kommagetrennt)', 'Tags (comma-separated)')}
                    <input className="g-input" value={draft.tags} placeholder="highlight, boss" onChange={(e) => setDraft({ ...draft, tags: e.target.value })} />
                  </label>
                  <label className="g-label">
                    {t('Notiz', 'Note')}
                    <input className="g-input" value={draft.note} maxLength={600} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
                  </label>
                </div>
                <div className="g-row">
                  <button type="button" className="g-btn primary sm" onClick={() => void saveMetadata()}>
                    <Save size={13} /> {t('Details speichern', 'Save details')}
                  </button>
                  <button
                    type="button"
                    className={`g-btn sm ${selectedClip.favorite ? 'active' : ''}`}
                    onClick={() => void updateClip(selectedClip.id, { favorite: !selectedClip.favorite })}
                  >
                    <Star size={13} fill={selectedClip.favorite ? 'currentColor' : 'none'} /> {selectedClip.favorite ? t('Favorit', 'Favorite') : t('Favorisieren', 'Favorite')}
                  </button>
                  <button type="button" className="g-btn sm" onClick={() => void exportClip(selectedClip)}>
                    <Download size={13} /> {t('Exportieren', 'Export')}
                  </button>
                  <button type="button" className="g-btn sm" onClick={() => void gamingInvoke('nero:gaming:replay-clip-reveal', { id: selectedClip.id }).catch(() => undefined)}>
                    <FolderOpen size={13} /> {t('Im Ordner zeigen', 'Show in folder')}
                  </button>
                  <button type="button" className="g-btn danger sm" onClick={() => setDeletePending(selectedClip)}>
                    <Trash2 size={13} /> {t('Löschen', 'Delete')}
                  </button>
                </div>
                <dl className="g-kv">
                  <dt>{t('Quelle', 'Source')}</dt>
                  <dd>{sourceLabel(selectedClip.source)}</dd>
                  <dt>{t('Format', 'Format')}</dt>
                  <dd>{selectedClip.mimeType || (selectedClip.type === 'screenshot' ? 'image/png' : 'video/webm')}</dd>
                  {selectedClip.type === 'video' && (
                    <>
                      <dt>{t('Auflösung / FPS', 'Resolution / FPS')}</dt>
                      <dd>{selectedClip.width && selectedClip.height ? `${selectedClip.width} × ${selectedClip.height}` : '—'} · {selectedClip.fps ? `${selectedClip.fps} FPS` : '—'}</dd>
                      <dt>{t('Dauer', 'Duration')}</dt>
                      <dd>{formatClock(selectedClip.durationMs / 1000)} ({Math.round(selectedClip.durationMs)} ms)</dd>
                      <dt>{t('Audio', 'Audio')}</dt>
                      <dd>
                        {selectedClip.hasAudio
                          ? `${t('vorhanden', 'present')}${selectedClip.microphone ? ' · Mikrofon' : ''}${selectedClip.systemAudio ? ' · Systemton' : ''}`
                          : t('keine Audiospur', 'no audio track')}
                      </dd>
                    </>
                  )}
                  <dt>{t('Datei', 'File')}</dt>
                  <dd className="g-mono">{selectedClip.fileName}</dd>
                </dl>
                {selectedClip.type === 'video' && (
                  <div className="replay-trim-box">
                    <div className="g-section-title"><Scissors size={13} /> {t('Clip trimmen', 'Trim clip')}</div>
                    <div className="g-row">
                      <label className="g-label">
                        {t('Start (s)', 'Start (s)')}
                        <input
                          className="g-input"
                          type="number"
                          min={0}
                          max={Math.max(0, selectedClip.durationMs / 1000)}
                          step={0.1}
                          value={trimStart}
                          onChange={(e) => setTrimStart(Number(e.target.value) || 0)}
                        />
                      </label>
                      <label className="g-label">
                        {t('Ende (s)', 'End (s)')}
                        <input
                          className="g-input"
                          type="number"
                          min={0}
                          max={Math.max(0, selectedClip.durationMs / 1000)}
                          step={0.1}
                          value={trimEnd}
                          onChange={(e) => setTrimEnd(Number(e.target.value) || 0)}
                        />
                      </label>
                      <button type="button" className="g-btn primary" style={{ alignSelf: 'flex-end' }} onClick={() => void trimSelected()} disabled={busy !== '' || !selectedClip.exists}>
                        {busy === 'trim' ? <Loader2 size={14} className="replay-spin" /> : <Scissors size={14} />} {t('Neuen Clip trimmen', 'Trim to new clip')}
                      </button>
                    </div>
                    {busy === 'trim' && (
                      <div className="g-col">
                        <div className="g-bar"><div className="g-bar-fill" style={{ width: `${trimProgress}%` }} /></div>
                        <span className="g-small g-muted">{t('Echtzeit-Reencode läuft …', 'Real-time re-encode running …')} {Math.round(trimProgress)}%</span>
                      </div>
                    )}
                    <span className="g-small g-muted">
                      {t(
                        'Erzeugt einen neuen WebM-Clip in Echtzeit (Dauer = Bereichslänge, Qualitätsverlust möglich, Ton nur wenn verfügbar). Original bleibt unverändert.',
                        'Creates a new WebM clip in real time (takes the range length, possible quality loss, audio only if available). Original is unchanged.',
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}
          </Panel>
        </div>
      </>
    );
  }

  function renderSettings() {
    return (
      <>
        <PageHead
          kicker="NERO GAMING"
          title={t('Einstellungen', 'Settings')}
          description={t('Aufnahme, Puffer, Hotkeys, Spielerkennung und Speicherort konfigurieren.', 'Configure capture, buffer, hotkeys, game detection and save location.')}
          actions={
            <>
              <button type="button" className="g-btn primary" onClick={() => void saveSettings()} disabled={busy !== ''}>
                {busy === 'settings' ? <Loader2 size={14} className="replay-spin" /> : <Save size={14} />} {t('Einstellungen speichern', 'Save settings')}
              </button>
            </>
          }
        />
        {renderMessage()}
        <div className="g-grid replay-two-col">
          <Panel title={t('Aufnahme & Puffer', 'Capture & buffer')}>
            <div className="g-grid g-grid-2">
              <label className="g-label">
                {t('Pufferlänge (Sekunden)', 'Buffer length (seconds)')}
                <input className="g-input" type="number" min={5} max={600} value={settings.bufferSeconds} onChange={(e) => patchSettings({ bufferSeconds: Number(e.target.value) || 30 })} />
              </label>
              <label className="g-label">
                {t('Bitrate (Mbit/s)', 'Bitrate (Mbit/s)')}
                <input className="g-input" type="number" min={2} max={50} step={0.5} value={settings.bitrateMbps} onChange={(e) => patchSettings({ bitrateMbps: Number(e.target.value) || 8 })} />
              </label>
              <label className="g-label">
                {t('Auflösung', 'Resolution')}
                <select className="g-select" value={settings.resolution} onChange={(e) => patchSettings({ resolution: e.target.value as ReplaySettings['resolution'] })}>
                  <option value="720p">1280 × 720</option>
                  <option value="1080p">1920 × 1080</option>
                  <option value="native">{t('Nativ', 'Native')}</option>
                </select>
              </label>
              <label className="g-label">
                {t('Bildrate', 'Frame rate')}
                <select className="g-select" value={settings.fps} onChange={(e) => patchSettings({ fps: Number(e.target.value) as ReplaySettings['fps'] })}>
                  <option value={15}>15 FPS</option>
                  <option value={30}>30 FPS</option>
                  <option value={60}>60 FPS</option>
                </select>
              </label>
              <label className="g-label">
                {t('Encoder-Präferenz', 'Encoder preference')}
                <select className="g-select" value={settings.encoderPreference} onChange={(e) => patchSettings({ encoderPreference: e.target.value as ReplaySettings['encoderPreference'] })}>
                  <option value="auto">{t('Automatisch', 'Automatic')}</option>
                  <option value="vp9">VP9</option>
                  <option value="vp8">VP8</option>
                  <option value="h264">H.264</option>
                </select>
              </label>
              <label className="g-label">
                {t('Qualität', 'Quality')}
                <select className="g-select" value={settings.quality} onChange={(e) => patchSettings({ quality: e.target.value as ReplaySettings['quality'] })}>
                  <option value="low">{t('Kompakt', 'Compact')}</option>
                  <option value="balanced">{t('Ausgewogen', 'Balanced')}</option>
                  <option value="high">{t('Hoch', 'High')}</option>
                </select>
              </label>
            </div>
            <div className="g-row" style={{ marginTop: 10 }}>
              <label className="replay-check">
                <input type="checkbox" checked={settings.systemAudio} onChange={(e) => patchSettings({ systemAudio: e.target.checked })} />
                <Volume2 size={14} /> {t('Systemaudio (Loopback)', 'System audio (loopback)')}
              </label>
              <label className="replay-check">
                <input type="checkbox" checked={settings.mic} onChange={(e) => patchSettings({ mic: e.target.checked })} />
                <Mic size={14} /> {t('Mikrofon', 'Microphone')}
              </label>
            </div>
            <label className="g-label" style={{ marginTop: 12 }}>
              {t('Spiele-Prozesse für automatische Aufnahme', 'Game processes for automatic capture')}
              <input
                className="g-input"
                value={settings.autoRecordGames.join(', ')}
                placeholder="Game-Win64-Shipping, cs2"
                onChange={(e) =>
                  patchSettings({
                    autoRecordGames: e.target.value
                      .split(',')
                      .map((s) => s.trim().replace(/\.exe$/i, ''))
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <label className="g-label" style={{ marginTop: 10 }}>
              {t('Speicherort für neue Aufnahmen und Exporte (optional)', 'Location for new recordings and exports (optional)')}
              <div className="g-row">
                <input className="g-input" style={{ flex: 1 }} value={settings.saveDir} readOnly placeholder={info?.clipsDir || t('Standard: Clips-Ordner der App', 'Default: app Clips folder')} />
                <button
                  type="button"
                  className="g-btn sm"
                  onClick={async () => {
                    try {
                      const r = await gamingInvoke<{ ok: boolean; path?: string; cancelled?: boolean }>('nero:gaming:replay-pick-save-dir');
                      if (r?.ok && r.path) patchSettings({ saveDir: r.path });
                    } catch (e) {
                      notify('err', errorText(e));
                    }
                  }}
                >
                  <FolderOpen size={13} /> {t('Wählen', 'Choose')}
                </button>
                <button type="button" className="g-btn sm ghost" onClick={() => patchSettings({ saveDir: '' })}>{t('Zurücksetzen', 'Reset')}</button>
              </div>
            </label>
          </Panel>
          <Panel title={t('Hotkeys', 'Hotkeys')} hint={t('Globale Tasten auch bei minimiertem Fenster', 'Global keys also while minimized')}>
            {hotkeyEntries.map((h) => (
              <label key={h.key} className="g-label" style={{ marginBottom: 8 }}>
                {h.label}
                <input
                  className="g-input g-mono"
                  value={settings.hotkeys[h.key]}
                  onChange={(e) => patchSettings({ hotkeys: { ...settings.hotkeys, [h.key]: e.target.value } })}
                />
              </label>
            ))}
            <div className="g-muted g-small" style={{ marginBottom: 8 }}>
              {t('Beispiele: CommandOrControl+Shift+F9, Alt+F10, F11. Speichern registriert die Hotkeys neu.', 'Examples: CommandOrControl+Shift+F9, Alt+F10, F11. Saving registers the hotkeys again.')}
            </div>
            {hotkeyState ? (
              hotkeyState.skipped ? (
                <Notice tone="info">{t('Hotkeys im Testmodus nicht registriert.', 'Hotkeys not registered in test mode.')}</Notice>
              ) : hotkeyState.ok ? (
                <Notice tone="ok"><CheckCircle2 size={14} /> {t('Alle Hotkeys registriert.', 'All hotkeys registered.')}</Notice>
              ) : (
                <Notice tone="warn">
                  <AlertTriangle size={14} />
                  <span>
                    {t('Einige Hotkeys konnten nicht registriert werden: ', 'Some hotkeys could not be registered: ')}
                    {(hotkeyState.failed || []).map((f) => `${f.action} (${f.accelerator}): ${f.error}`).join('; ')}
                  </span>
                </Notice>
              )
            ) : null}
            <div className="g-row" style={{ marginTop: 8 }}>
              <button type="button" className="g-btn sm" onClick={() => void registerHotkeys()}>
                <RefreshCw size={13} /> {t('Hotkeys jetzt registrieren', 'Register hotkeys now')}
              </button>
            </div>
          </Panel>
        </div>
        <div className="g-grid replay-two-col">
          <Panel title={t('Speicherorte', 'Storage locations')}>
            <dl className="g-kv">
              <dt>{t('Clips', 'Clips')}</dt>
              <dd className="g-mono">{info?.clipsDir || '—'}</dd>
              <dt>{t('Screenshots', 'Screenshots')}</dt>
              <dd className="g-mono">{info?.shotsDir || '—'}</dd>
              <dt>{t('Konfiguration', 'Configuration')}</dt>
              <dd className="g-mono">{info?.dataDir || '—'}</dd>
            </dl>
            <div className="g-row" style={{ marginTop: 10 }}>
              <button type="button" className="g-btn sm" onClick={() => void openFolder('Clips')}><FolderOpen size={13} /> {t('Clips öffnen', 'Open clips')}</button>
              <button type="button" className="g-btn sm" onClick={() => void openFolder('Screenshots')}><Camera size={13} /> {t('Screenshots öffnen', 'Open screenshots')}</button>
            </div>
          </Panel>
          <Panel title={t('Diagnose & Grenzen', 'Diagnostics & limits')}>
            <div className="g-col g-small g-muted">
              <span>
                {t(
                  'Aufnahme und Puffer laufen vollständig lokal. Keine Cloud, kein Upload, keine versteckte Aufnahme. Der sichtbare Status zeigt immer, ob aufgenommen wird. Systemaudio hängt von Windows-Loopback und Chromium ab; Mikrofon und Systemaudio werden bei Bedarf über WebAudio gemischt.',
                  'Capture and buffer run fully local. No cloud, no upload, no hidden recording. The visible status always shows whether capture is active. System audio depends on Windows loopback and Chromium; microphone and system audio are mixed via WebAudio when needed.',
                )}
              </span>
              <span>
                {t(
                  'Grenzen: WebM-Ausgabe (kein MP4), Pufferrotation speichert das letzte vollständige Segment, Trimmen ist Echtzeit-Reencode, sehr große Puffer benötigen viel RAM, Aufnahme über geschützte DRM-Inhalte kann schwarz bleiben.',
                  'Limits: WebM output (no MP4), buffer rotation saves the last complete segment, trimming is a real-time re-encode, very large buffers need RAM, capture of protected DRM content may stay black.',
                )}
              </span>
            </div>
            <button type="button" className="g-btn sm" onClick={() => void exportDiagnostics()}>
              <Download size={13} /> {t('Diagnose exportieren', 'Export diagnostics')}
            </button>
          </Panel>
        </div>
      </>
    );
  }

  function sourceLabel(source: string | undefined): string {
    if (source === 'instant') return t('Instant Replay', 'Instant Replay');
    if (source === 'trim') return t('Getrimmt', 'Trimmed');
    if (source === 'screenshot') return 'Screenshot';
    return t('Manuell', 'Manual');
  }

  return (
    <>
      <GamingShell
        appId="neroreplay"
        name="NeroReplay"
        subtitle={t('Gameplay-Aufnahme & Instant Replay', 'Gameplay capture & instant replay')}
        version={REPLAY_VERSION}
        lang={lang}
        theme={prefs.theme}
        onLang={setLang}
        onTheme={setTheme}
        sections={sections}
        active={section}
        onSection={setSection}
        headerRight={
          <span className={`g-pill ${captureState === 'manual' ? 'tone-err' : captureState === 'instant' ? 'tone-accent' : ''}`}>
            <span className={`replay-rec-dot ${capturing ? 'on' : ''}`} />
            {captureState === 'manual'
              ? t('Aufnahme läuft', 'Recording')
              : captureState === 'instant'
                ? t('Instant Replay scharf', 'Instant Replay armed')
                : t('Bereit', 'Idle')}
          </span>
        }
      >
        {section === 'overview' && renderOverview()}
        {section === 'capture' && renderCapture()}
        {section === 'clips' && renderClips()}
        {section === 'settings' && renderSettings()}
      </GamingShell>
      {renderPreviewVideo(false)}
      {renderSourcePickerModal()}
      {renderDeleteModal()}
    </>
  );
}
