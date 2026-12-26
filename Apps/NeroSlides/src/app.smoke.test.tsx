// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createRoot } from 'react-dom/client';
import App from './App';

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

    root.unmount();
    container.remove();
  });
});
