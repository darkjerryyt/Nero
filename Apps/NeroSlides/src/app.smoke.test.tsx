// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createRoot } from 'react-dom/client';
import App from './App';

function clickByTitle(container: HTMLElement, titlePart: string) {
  const btn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    (b.getAttribute('title') || '').includes(titlePart),
  );
  expect(btn, `Button mit Titel „${titlePart}“`).toBeTruthy();
  btn!.click();
}

describe('Oberfläche (Smoke-Test)', () => {
  it('rendert Editor, Werkzeugleiste und Statusleiste ohne Absturz', async () => {
    const g = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    g.IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(<App />);
    await new Promise((r) => setTimeout(r, 120));

    expect(container.textContent).toContain('NeroSlides');
    expect(container.querySelector('.slide-toolbar')).not.toBeNull();
    expect(container.querySelector('.slide-list')).not.toBeNull();
    expect(container.querySelector('.slide-inner')).not.toBeNull();
    expect(container.querySelector('.props-panel')).not.toBeNull();
    expect(container.textContent).toContain('Folie 1 / 1');
    expect(container.textContent).toContain('NeroSlides 2.0.0');
    expect(container.querySelector('.slide-group')).not.toBeNull();

    root.unmount();
    container.remove();
  });

  it('öffnet Coach-, Master- und SmartArt-Dialog ohne Fehler', async () => {
    const g = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    g.IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(<App />);
    await new Promise((r) => setTimeout(r, 100));

    clickByTitle(container, 'Präsentationscoach');
    await new Promise((r) => setTimeout(r, 40));
    expect(container.textContent).toContain('Präsentationscoach');
    expect(container.textContent).toContain('Design-Score');
    const closeBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('.n-dialog button')).find(
      (b) => b.getAttribute('aria-label') === 'Schließen',
    );
    closeBtn?.click();
    await new Promise((r) => setTimeout(r, 30));
    expect(container.querySelector('.n-dialog')).toBeNull();

    clickByTitle(container, 'Folienmaster bearbeiten');
    await new Promise((r) => setTimeout(r, 40));
    expect(container.querySelector('.n-dialog')?.textContent).toContain('Folienmaster bearbeiten');
    expect(container.querySelector('.n-dialog')?.textContent).toContain('Markentext');
    Array.from(container.querySelectorAll<HTMLButtonElement>('.n-dialog button'))
      .find((b) => b.getAttribute('aria-label') === 'Schließen')
      ?.click();
    await new Promise((r) => setTimeout(r, 30));

    clickByTitle(container, 'SmartArt');
    await new Promise((r) => setTimeout(r, 40));
    expect(container.querySelector('.n-dialog')?.textContent).toContain('SmartArt-ähnliche Grafik');
    expect(container.querySelector('.n-dialog')?.textContent).toContain('Vorschau');

    root.unmount();
    container.remove();
  });
});
