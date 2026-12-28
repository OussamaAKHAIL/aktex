// AKTeX — the “About AKTeX” part of Settings.
import { toast } from './toast';

export function createAbout(): HTMLElement {
  const section = document.createElement('section');
  section.className = 'about';
  section.setAttribute('aria-label', 'About AKTeX');
  section.innerHTML = `
    <img src="logo.png" alt="AKTeX" draggable="false" />
    <p data-version></p>
    <p class="hint">An offline LaTeX editor for Windows. Your files stay on your computer.</p>
    <div class="settings-row">
      <div class="settings-words"><h4>Something is wrong?</h4><p class="hint">The details have only versions, no names and no files.</p></div>
      <div class="settings-buttons">
        <button class="btn secondary" type="button" data-report>Report a problem</button>
        <button class="btn tertiary" type="button" data-copy>Copy details</button>
      </div>
    </div>
    <div class="settings-row">
      <div class="settings-words"><h4>Licenses</h4><p class="hint">© 2026 Oussama AKHAIL</p></div>
      <div class="settings-buttons">
        <button class="btn tertiary" type="button" data-license="aktex" aria-expanded="false" aria-controls="about-license">MIT License</button>
        <button class="btn tertiary" type="button" data-license="packages" aria-expanded="false" aria-controls="about-license">Open-source licenses</button>
      </div>
    </div>
    <pre id="about-license" tabindex="0" role="region" aria-label="License text" hidden></pre>`;
  const version = section.querySelector('[data-version]');
  const text = section.querySelector('pre');
  const licenses = section.querySelectorAll<HTMLButtonElement>('[data-license]');

  /** Runs an action, and says so when it fails. */
  const attempt = async (problem: string, action: () => Promise<void>): Promise<void> => {
    try {
      await action();
    } catch (error) {
      toast(`${problem}: ${error instanceof Error ? error.message : String(error)}`, 'error', 6000);
    }
  };

  void attempt('Could not read the version', async () => {
    const details = await window.aktext.aboutDetails();
    if (version) version.textContent = `Version ${details.version}`;
  });
  section.querySelector('[data-copy]')?.addEventListener('click', () => {
    void attempt('Could not copy the details', async () => {
      const details = await window.aktext.aboutDetails();
      await navigator.clipboard.writeText(`AKTeX ${details.version}\n${details.windows}\nLaTeX compiler: ${details.compiler}`);
      toast('Details copied');
    });
  });
  section.querySelector('[data-report]')?.addEventListener('click', () => {
    void attempt('Could not open the browser', () => window.aktext.reportProblem());
  });

  let shown: string | null = null;
  const show = (name: string | null): void => {
    shown = name;
    licenses.forEach((button) => button.setAttribute('aria-expanded', String(button.dataset.license === name)));
    if (text) text.hidden = name === null;
  };
  licenses.forEach((button) => button.addEventListener('click', () => {
    const name = button.dataset.license === 'packages' ? 'packages' : 'aktex';
    if (shown === name) {
      show(null);
      return;
    }
    void attempt('Could not open the license', async () => {
      const content = await window.aktext.readLicense(name);
      if (!text) return;
      text.textContent = content;
      show(name);
      text.scrollTop = 0;
      text.scrollIntoView({ block: 'nearest' });
    });
  }));
  return section;
}
