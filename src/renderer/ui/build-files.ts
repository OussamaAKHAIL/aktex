// AKTeX — the files that LaTeX makes next to a document. The project tree leaves
// them out; the button above the tree lists them.
import { FileNode, filesInTree, iconForFile, isBuildFile } from './filetree';
import { icon } from './icons';
import { closePanel, togglePanel } from './panel';
import { escapeHtml } from './toast';

/** Lists the build files under the button, or closes the list when it is open. */
export function toggleBuildFiles(anchor: HTMLElement, project: FileNode, handlers: {
  onOpenFile: (filePath: string) => void;
  onContextMenu: (event: MouseEvent, node: FileNode) => void;
}): void {
  togglePanel(anchor, { id: 'build-files', title: 'Files made by LaTeX', iconName: 'file', fill: (body) => {
    const files = filesInTree(isBuildFile, project);
    if (files.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'None yet. Logs and other files that LaTeX makes appear here after a compile.';
      body.append(empty);
    }
    for (const node of files) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'build-file';
      row.title = node.path;
      row.innerHTML = `${icon(iconForFile(node.path), 13)}<span>${escapeHtml(node.path.slice(project.path.length + 1).replace(/\\/g, '/'))}</span>`;
      row.addEventListener('click', () => {
        closePanel(); // it covers what is opened
        handlers.onOpenFile(node.path);
      });
      row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        handlers.onContextMenu(event, node);
      });
      body.append(row);
    }
  } });
}
