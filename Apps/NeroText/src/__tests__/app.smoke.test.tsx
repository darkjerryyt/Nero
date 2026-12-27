import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { initPlatform } from '@nero/platform';
import App from '../App';

// Grober Render-Smoke-Test: die App muss in einer DOM-Umgebung ohne Desktop-Bridge
// (Web/Android-Fallback) fehlerfrei starten und die wichtigsten Bedienelemente zeigen.
describe('NeroText-Oberfläche (Smoke-Test)', () => {
  it('rendert Titel, Werkzeugleiste und Statusleiste ohne Fehler', async () => {
    const container = document.createElement('div');
    container.id = 'root';
    document.body.innerHTML = '';
    document.body.appendChild(container);
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    await initPlatform();
    const errors: unknown[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args);
      origError(...args);
    };
    let root: ReturnType<typeof createRoot> | null = null;
    await act(async () => {
      root = createRoot(container);
      root.render(<App />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    const text = document.body.textContent || '';
    expect(text).toContain('NeroText');
    expect(text).toContain('Speichern');
    expect(text).toContain('Vorschau');
    expect(text).toContain('Wörter:');
    expect(text).toContain('Einfügen');
    expect(text).toContain('Extras');
    expect(text).toContain('Vorlage');
    expect(text).toContain('Formatvorlagen');
    expect(text).toContain('Schutz');
    expect(container.querySelector('.nero-editor')).not.toBeNull();

    await act(async () => {
      root?.unmount();
    });
    console.error = origError;
    const realErrors = errors.filter((e) => !String(e).includes('not implemented'));
    expect(realErrors).toEqual([]);
  });
});
