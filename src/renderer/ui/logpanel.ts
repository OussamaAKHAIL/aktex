// AKTeX — collapsible Output / Problems terminal.
// Closed at every launch. A compile that makes no PDF opens it, and so does the user;
// otherwise the bar at the bottom says how many errors and warnings there are.
import { icon } from './icons';

export type LogType = 'info' | 'error' | 'warning';
type LogTab = 'output' | 'problems';

let collapsed = true;
let activeTab: LogTab = 'output';

/** pdflatex finds what is still wrong again in each run, so only its last run counts. */
const inLastRun = { error: 0, warning: 0 };
const elsewhere = { error: 0, warning: 0 };
let lastRun = 0;

const COLLAPSE_ICON_ID = 'ak-icon-log-close';
const EXPAND_ICON_ID = 'ak-icon-log-open';

function useIcon(button: HTMLButtonElement, iconId: string): void {
  const use = button.querySelector('use');
  if (use) use.setAttribute('href', `#${iconId}`);
}

function refreshLogToggle(): void {
  const panel = document.getElementById('log-panel');
  const splitter = document.getElementById('log-splitter');
  if (!panel || !splitter) return;
  panel.classList.toggle('collapsed', collapsed);
  splitter.classList.toggle('hidden', collapsed);

  const title = collapsed ? 'Open log panel' : 'Collapse log panel';
  for (const id of ['btn-log-collapse', 'btn-toggle-log-title']) {
    const button = document.getElementById(id) as HTMLButtonElement | null;
    if (!button) continue;
    button.title = title;
    button.setAttribute('aria-label', title);
    button.setAttribute('aria-expanded', String(!collapsed));
    useIcon(button, collapsed ? EXPAND_ICON_ID : COLLAPSE_ICON_ID);
  }
}

export function setLogCollapsed(next: boolean): void {
  collapsed = next;
  refreshLogToggle();
  const logScroll = document.getElementById('log-scroll');
  if (logScroll) logScroll.scrollTop = logScroll.scrollHeight; // it does not scroll while it is closed
}

export function openLog(): void {
  if (collapsed) setLogCollapsed(false);
}

export function toggleLog(): void {
  setLogCollapsed(!collapsed);
}

export function problemCount(type: 'error' | 'warning'): number {
  return inLastRun[type] + elsewhere[type];
}

/** Shows the numbers, in the closed bar and next to “Problems”. */
function showCounts(): void {
  const problems = (['error', 'warning'] as const)
    .map((type) => ({ type, count: problemCount(type) }))
    .filter(({ count }) => count > 0)
    .map(({ type, count }) => ({ type, text: `${count} ${type}${count === 1 ? '' : 's'}` }));
  const summary = document.getElementById('log-summary');
  const total = document.getElementById('problem-count');
  if (!summary || !total) return;
  const label = ['Open the terminal', ...problems.map(({ text }) => text)].join(', ');
  if (summary.getAttribute('aria-label') === label) return; // drawing it again would lose a click on it
  summary.setAttribute('aria-label', label);
  summary.innerHTML = `${icon('terminal', 14)}<span>Terminal</span>${problems.map(({ type, text }) => `<span class="log-${type}">${icon(type, 13)}${text}</span>`).join('')}`;
  const all = problemCount('error') + problemCount('warning');
  total.textContent = all ? `(${all})` : '';
  total.className = problems[0]?.type === 'error' ? 'log-error' : 'log-warning';
}

function hideUnlessProblem(row: HTMLElement): void {
  row.hidden = activeTab === 'problems' && row.dataset.type === 'info';
}

export function addLog(line: string, type: LogType = 'info', { link, run = 0 }: { link?: { text: string; onClick: () => void }; run?: number } = {}): void {
  const logScroll = document.getElementById('log-scroll');
  if (!logScroll) return;
  if (run > lastRun) {
    lastRun = run;
    Object.assign(inLastRun, { error: 0, warning: 0 });
    logScroll.querySelectorAll<HTMLElement>('[data-run]').forEach((row) => {
      row.dataset.type = 'info'; // it stays in the output
      hideUnlessProblem(row);
    });
  }
  if (type !== 'info') (run ? inLastRun : elsewhere)[type] += 1;

  const row = document.createElement('div');
  row.className = 'log-line';
  row.dataset.type = type;
  if (run) row.dataset.run = String(run);
  const time = document.createElement('time');
  time.className = 'timestamp';
  time.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const message = document.createElement('span');
  message.className = `log-${type}`;
  message.textContent = line;
  if (link) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link';
    button.textContent = link.text;
    button.addEventListener('click', link.onClick);
    message.append(' ', button);
  }
  row.append(time, message);
  hideUnlessProblem(row);
  logScroll.appendChild(row);
  logScroll.scrollTop = logScroll.scrollHeight;
  showCounts();
}

/** Whether a line in the log already has something to click. */
export function hasLogLink(): boolean {
  return document.querySelector('#log-scroll .link') !== null;
}

export function clearLog(): void {
  document.getElementById('log-scroll')?.replaceChildren();
  Object.assign(inLastRun, { error: 0, warning: 0 });
  Object.assign(elsewhere, { error: 0, warning: 0 });
  lastRun = 0;
  showCounts();
}

export function setLogTab(tab: LogTab): void {
  activeTab = tab;
  const logScroll = document.getElementById('log-scroll');
  if (!logScroll) return;
  document.querySelectorAll<HTMLButtonElement>('.log-tab').forEach((button) => {
    button.classList.toggle('active', button.dataset.log === tab);
  });
  logScroll.querySelectorAll<HTMLElement>('.log-line').forEach(hideUnlessProblem);
  logScroll.scrollTop = tab === 'problems' ? 0 : logScroll.scrollHeight; // the first problem often causes the others
}

export function initLogPanel(): void {
  const collapseButton = document.getElementById('btn-log-collapse');
  const titleButton = document.getElementById('btn-toggle-log-title');
  collapseButton?.addEventListener('click', toggleLog);
  titleButton?.addEventListener('click', toggleLog);

  document.querySelectorAll<HTMLButtonElement>('.log-tab').forEach((button) => {
    button.addEventListener('click', () => setLogTab(button.dataset.log === 'problems' ? 'problems' : 'output'));
  });

  document.getElementById('log-summary')?.addEventListener('click', () => {
    openLog();
    setLogTab(problemCount('error') + problemCount('warning') ? 'problems' : 'output');
    document.querySelector<HTMLElement>('.log-tab.active')?.focus(); // the bar itself is gone
  });

  refreshLogToggle();
  setLogTab(activeTab);
  showCounts();
}
