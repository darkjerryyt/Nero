import { useEffect, useState } from 'react';
import { FolderOpen, Palette, RefreshCw, Trash2, X } from 'lucide-react';
import { getPlatform } from './native';
import {
  chooseBackgroundImage,
  getSettings,
  refreshPlatformSettings,
  removeBackgroundImage,
  updateSettings,
} from './settings';
import type { NeroSettings } from './types';

const ACCENTS: { value: string; label: string; labelEn: string }[] = [
  { value: '#00E5FF', label: 'Cyan', labelEn: 'Cyan' },
  { value: '#00FF00', label: 'Nero-Grün', labelEn: 'Nero green' },
  { value: '#3B82F6', label: 'Blau', labelEn: 'Blue' },
  { value: '#A855F7', label: 'Violett', labelEn: 'Purple' },
  { value: '#FF4D4D', label: 'Rot', labelEn: 'Red' },
  { value: '#FFB020', label: 'Amber', labelEn: 'Amber' },
];

const COLOR_SCHEMES: { label: string; labelEn: string; accent: string; bg: string; panel: string }[] = [
  { label: 'Nero-Grün (Standard)', labelEn: 'Nero green (default)', accent: '#00FF00', bg: '', panel: '' },
  { label: 'Blau', labelEn: 'Blue', accent: '#3B82F6', bg: '#060B14', panel: '#0C1422' },
  { label: 'Violett', labelEn: 'Purple', accent: '#A855F7', bg: '#0A0714', panel: '#130E22' },
  { label: 'Rot', labelEn: 'Red', accent: '#FF4D4D', bg: '#140808', panel: '#221010' },
  { label: 'Amber', labelEn: 'Amber', accent: '#FFB020', bg: '#120E06', panel: '#1F190D' },
];

/**
 * Gemeinsamer Dialog „Design & Hintergrund“ für alle Nero-Anwendungen.
 * Speichert Farben und Hintergrundbild zentral in %APPDATA%\NeroEcosystem (platform.json),
 * damit die Einstellungen nach Updates und nach dem Schließen erhalten bleiben.
 */
export function AppearanceDialog({
  open,
  onClose,
  lang = 'de',
}: {
  open: boolean;
  onClose: () => void;
  lang?: 'de' | 'en';
}) {
  const [settings, setSettings] = useState<NeroSettings>(() => getSettings());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const desktop = getPlatform() === 'windows';
  const de = lang !== 'en';
  const t = (a: string, b: string) => (de ? a : b);

  useEffect(() => {
    if (!open) return;
    setSettings(getSettings());
    setMessage('');
    setError('');
    let alive = true;
    void refreshPlatformSettings().then((s) => {
      if (alive) setSettings(s);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  if (!open) return null;

  const accent = (/^#[0-9a-fA-F]{6}$/.test(settings.accent) ? settings.accent : '#00FF00').toUpperCase();
  const defaultBg = settings.theme === 'light' ? '#EEF3F0' : '#070A09';
  const defaultPanel = settings.theme === 'light' ? '#FFFFFF' : '#0F1513';

  async function patch(p: Partial<NeroSettings>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const next = await updateSettings(p);
      setSettings(next);
    } catch (e) {
      setError(String((e && (e as Error).message) || e));
    } finally {
      setBusy(false);
    }
  }

  async function chooseImage() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await chooseBackgroundImage();
      if (res.cancelled) return;
      if (!res.ok || !res.bgImage) {
        setError(res.error || t('Bild konnte nicht übernommen werden.', 'Could not apply the image.'));
        return;
      }
      setSettings(getSettings());
      setMessage(
        res.fileName
          ? t(`Hintergrundbild „${res.fileName}“ übernommen.`, `Background image “${res.fileName}” applied.`)
          : t('Hintergrundbild übernommen.', 'Background image applied.'),
      );
    } catch (e) {
      setError(String((e && (e as Error).message) || e));
    } finally {
      setBusy(false);
    }
  }

  async function removeImage() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await removeBackgroundImage();
      if (!res.ok) {
        setError(res.error || t('Bild konnte nicht entfernt werden.', 'Could not remove the image.'));
        return;
      }
      setSettings(getSettings());
      setMessage(t('Hintergrundbild entfernt.', 'Background image removed.'));
    } catch (e) {
      setError(String((e && (e as Error).message) || e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="nero-appearance-backdrop" role="presentation" onClick={onClose}>
      <div
        className="nero-appearance-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('Design & Hintergrund', 'Design & background')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="nero-appearance-head">
          <h2>
            <Palette size={16} /> {t('Design & Hintergrund', 'Design & background')}
          </h2>
          <button type="button" className="nero-appearance-icon" onClick={onClose} aria-label={t('Schließen', 'Close')}>
            <X size={16} />
          </button>
        </div>
        <div className="nero-appearance-body">
          <p className="nero-appearance-hint">
            {t(
              'Farben und Hintergrundbild gelten für alle Nero-Programme und bleiben nach Updates und nach dem Schließen gespeichert.',
              'Colors and background image apply to all Nero programs and stay saved after updates and after closing.',
            )}
          </p>

          <div className="nero-appearance-section">
            <span className="nero-appearance-label">{t('Akzentfarbe', 'Accent color')}</span>
            <div className="nero-appearance-swatches">
              {ACCENTS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  title={de ? a.label : a.labelEn}
                  aria-label={de ? a.label : a.labelEn}
                  className={`nero-appearance-swatch ${accent === a.value.toUpperCase() ? 'active' : ''}`}
                  style={{ background: a.value }}
                  disabled={busy}
                  onClick={() => void patch({ accent: a.value })}
                />
              ))}
            </div>
          </div>

          <div className="nero-appearance-grid">
            <label className="nero-appearance-field">
              <span>{t('Eigene Akzentfarbe', 'Custom accent color')}</span>
              <div className="nero-appearance-color">
                <input
                  type="color"
                  value={accent}
                  disabled={busy}
                  onChange={(e) => void patch({ accent: e.target.value.toUpperCase() })}
                />
                <code>{accent}</code>
              </div>
            </label>
            <label className="nero-appearance-field">
              <span>{t('Hintergrundfarbe', 'Background color')}</span>
              <div className="nero-appearance-color">
                <input
                  type="color"
                  value={(settings.bgColor || defaultBg).toUpperCase()}
                  disabled={busy}
                  onChange={(e) => void patch({ bgColor: e.target.value.toUpperCase() })}
                />
                <code>{settings.bgColor || t('Standard', 'Default')}</code>
              </div>
            </label>
            <label className="nero-appearance-field">
              <span>{t('Flächenfarbe (Panels)', 'Surface color (panels)')}</span>
              <div className="nero-appearance-color">
                <input
                  type="color"
                  value={(settings.panelColor || defaultPanel).toUpperCase()}
                  disabled={busy}
                  onChange={(e) => void patch({ panelColor: e.target.value.toUpperCase() })}
                />
                <code>{settings.panelColor || t('Standard', 'Default')}</code>
              </div>
            </label>
          </div>

          <div className="nero-appearance-section">
            <span className="nero-appearance-label">{t('Farbschema-Vorlagen', 'Color schemes')}</span>
            <div className="nero-appearance-row">
              {COLOR_SCHEMES.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  className="nero-appearance-btn"
                  disabled={busy}
                  onClick={() => void patch({ accent: s.accent, bgColor: s.bg, panelColor: s.panel })}
                >
                  {de ? s.label : s.labelEn}
                </button>
              ))}
              <button
                type="button"
                className="nero-appearance-btn"
                disabled={busy}
                onClick={() => void patch({ accent: '#00FF00', bgColor: '', panelColor: '', bgDim: 55 })}
              >
                <RefreshCw size={13} /> {t('Farben zurücksetzen', 'Reset colors')}
              </button>
            </div>
          </div>

          <div className="nero-appearance-divider" />

          <div className="nero-appearance-section">
            <span className="nero-appearance-label">{t('Eigenes Hintergrundbild', 'Custom background image')}</span>
            <div className="nero-appearance-row">
              <button type="button" className="nero-appearance-btn" disabled={!desktop || busy} onClick={() => void chooseImage()}>
                <FolderOpen size={14} />{' '}
                {settings.bgImage ? t('Bild wechseln …', 'Change image …') : t('Bild wählen …', 'Choose image …')}
              </button>
              {settings.bgImage && (
                <button type="button" className="nero-appearance-btn danger" disabled={busy} onClick={() => void removeImage()}>
                  <Trash2 size={14} /> {t('Entfernen', 'Remove')}
                </button>
              )}
              <span className="nero-appearance-small">
                {settings.bgImage
                  ? t(`Aktiv: ${settings.bgImage}`, `Active: ${settings.bgImage}`)
                  : t(
                      'PNG, JPG, WebP, BMP oder GIF · maximal 10 MB · wird im Nero-Datenordner gespeichert',
                      'PNG, JPG, WebP, BMP or GIF · max. 10 MB · saved in the Nero data folder',
                    )}
              </span>
            </div>
          </div>

          <label className="nero-appearance-field">
            <span>
              {t('Abdunklung des Hintergrundbilds', 'Background dimming')} ({settings.bgDim} %)
            </span>
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={settings.bgDim}
              disabled={busy || !settings.bgImage}
              onChange={(e) => void patch({ bgDim: Number(e.target.value) })}
            />
          </label>

          {message && <div className="nero-appearance-msg ok">{message}</div>}
          {error && <div className="nero-appearance-msg err">{error}</div>}
          {!desktop && (
            <div className="nero-appearance-small">
              {t(
                'Hintergrundbild und eigene Farben können nur in der Windows-App geändert werden.',
                'Background image and custom colors can only be changed in the Windows app.',
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
