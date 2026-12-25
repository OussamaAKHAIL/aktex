// AKTeX — the project list on the homepage.
import { icon } from './icons';
import { escapeHtml } from './toast';

export interface KnownProject {
  path: string;
  opened: number;
}

export interface HomeHandlers {
  onOpen: (directory: string) => void;
  onRemove: (directory: string) => void;
}

export function renderProjects(projects: KnownProject[], openProject: string | null, handlers: HomeHandlers): void {
  const list = document.getElementById('home-list');
  if (!list) return;
  if (projects.length === 0) {
    list.innerHTML = '<p class="home-empty">No projects yet. Create one, open a folder or import a ZIP, and it stays listed here.</p>';
    return;
  }
  list.replaceChildren(...projects.map(({ path: directory, opened }) => {
    const name = escapeHtml(directory.split(/[\\/]/).filter(Boolean).pop() ?? directory);
    const row = document.createElement('div');
    row.className = 'home-project';
    row.innerHTML = `
      <button class="home-project-open" type="button" title="${escapeHtml(directory)}">
        ${icon('folder', 18)}
        <span class="home-project-text"><strong>${name}</strong><small>${escapeHtml(directory)}</small></span>
        ${directory === openProject
          ? '<span class="home-project-current">Open now</span>'
          : `<span class="home-project-date">${escapeHtml(new Date(opened).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}</span>`}
      </button>
      <button class="icon-btn" type="button" title="Remove from this list (keeps the folder)" aria-label="Remove ${name} from this list">${icon('close', 14)}</button>`;
    row.firstElementChild?.addEventListener('click', () => handlers.onOpen(directory));
    row.lastElementChild?.addEventListener('click', () => handlers.onRemove(directory));
    return row;
  }));
}
