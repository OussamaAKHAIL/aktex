// AKTeX — image insertion dialog.
//
// The chosen image is copied into `<project>/figures/` through the main
// process so the generated LaTeX uses a portable relative path. A blob URL is
// used for the local preview; the CSP explicitly allows `blob:` images.

import { changedLine, inBraces, readFloat } from '../editor/insertions';
import { readSize, withPercent } from '../editor/picture-size';
import { namedSigns, typedSigns } from '../editor/signs';
import { InsertTarget, refuseOriginal } from './insert-dialog';
import { toast } from './toast';

export interface ImageInsertOptions extends InsertTarget {
  projectPath: string | null;
  /** LaTeX looks for pictures from the folder of the document. */
  documentFolder: string | null;
  /** A slide is not high, and LaTeX does not move what is too much to the next one. */
  isSlide: boolean;
}

/** In percent of the width of the text. */
const SIZE = 80;
/** LaTeX moves a picture to where it fits best, except with the first one. */
const PLACES: Array<[letter: string, name: string]> = [
  ['H', 'Exactly here'], ['h', 'About here'], ['t', 'Top of a page'], ['b', 'Bottom of a page'], ['p', 'A page for pictures'],
];

export function mimeFor(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase();
  switch (extension) {
    case 'jpg':
    case 'jpeg': return 'image/jpeg';
    case 'gif': return 'image/gif';
    case 'webp': return 'image/webp';
    case 'bmp': return 'image/bmp';
    case 'svg': return 'image/svg+xml';
    default: return 'image/png';
  }
}

export function sanitizeLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, '-').replace(/[^a-zA-Z0-9:_-]/g, '');
}

export function openImageInserter(options: ImageInsertOptions): void {
  const existing = document.getElementById('image-inserter-overlay');
  if (existing) {
    existing.querySelector<HTMLButtonElement>('[data-image-action="choose"]')?.click();
    return;
  }

  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = 'image-inserter-overlay';
  overlay.innerHTML = `
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="image-inserter-title">
      <div class="dialog-head">
        <h2 id="image-inserter-title">${options.original === undefined ? 'Insert' : 'Edit'} Image</h2>
        <span class="dialog-sub">Copied into the project</span>
        <button class="dialog-close" type="button" aria-label="Close image dialog">
          <svg class="ak-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><use href="#ak-icon-close"></use></svg>
        </button>
      </div>
      <div class="dialog-body">
        <div class="image-drop" id="image-drop" role="button" tabindex="0" aria-label="Choose an image">
          <svg class="ak-icon" width="30" height="30" viewBox="0 0 16 16" aria-hidden="true"><use href="#ak-icon-image"></use></svg>
          <strong>Choose an image</strong>
          <span class="hint">PNG, JPG, GIF, WebP, BMP or SVG</span>
          <button class="btn secondary" type="button" data-image-action="choose">Browse…</button>
        </div>
        <div class="image-meta" id="image-meta"></div>
        <div class="field-row" style="margin-top:14px">
          <div class="field" style="max-width:250px">
            <label for="image-size">Size, in % of the text width</label>
            <div class="image-size">
              <input id="image-slider" type="range" min="5" max="100" step="5" value="${SIZE}" aria-label="Size of the picture" />
              <input id="image-size" type="number" min="1" max="100" step="any" value="${SIZE}" required />
              <span aria-hidden="true">%</span>
            </div>
          </div>
          <div class="field" style="max-width:170px">
            <label for="image-placement">Placement</label>
            <select id="image-placement" title="“Exactly here” keeps the picture where your cursor is. With the others, LaTeX can move it to another page.">
              ${PLACES.map(([letter, name]) => `<option value="${letter}">${name}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="image-caption">Caption (optional)</label>
            <input id="image-caption" type="text" placeholder="A descriptive caption" />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="image-label">Label (optional)</label>
            <input id="image-label" type="text" placeholder="fig:diagram" spellcheck="false" />
          </div>
        </div>
        <p class="hint" id="image-note" hidden></p>
        <div class="check-row">
          <label><input type="checkbox" id="image-figure" checked /> Wrap in a figure environment</label>
          <label><input type="checkbox" id="image-center" checked /> Center the graphic</label>
        </div>
        <p class="hint">The image will be copied to <code>figures/</code> inside the current project and referenced with a relative path.</p>
      </div>
      <div class="dialog-foot">
        <button class="btn secondary" type="button" data-image-action="cancel">Cancel</button>
        <span class="foot-spacer"></span>
        <button class="btn secondary" type="button" data-image-action="graphic" disabled${options.original === undefined ? '' : ' hidden'}>Insert graphic only</button>
        <button class="btn primary" type="button" data-image-action="insert" disabled>${options.original === undefined ? 'Insert' : 'Update'}</button>
      </div>
    </div>`;

  document.getElementById('overlay-root')?.appendChild(overlay);

  const drop = overlay.querySelector<HTMLElement>('#image-drop');
  const meta = overlay.querySelector<HTMLElement>('#image-meta');
  const sizeInput = overlay.querySelector<HTMLInputElement>('#image-size');
  const slider = overlay.querySelector<HTMLInputElement>('#image-slider');
  const note = overlay.querySelector<HTMLElement>('#image-note');
  const placement = overlay.querySelector<HTMLSelectElement>('#image-placement');
  const caption = overlay.querySelector<HTMLInputElement>('#image-caption');
  const label = overlay.querySelector<HTMLInputElement>('#image-label');
  const figureCheck = overlay.querySelector<HTMLInputElement>('#image-figure');
  const centerCheck = overlay.querySelector<HTMLInputElement>('#image-center');
  const insertButton = overlay.querySelector<HTMLButtonElement>('[data-image-action="insert"]');
  const graphicButton = overlay.querySelector<HTMLButtonElement>('[data-image-action="graphic"]');
  if (!drop || !meta || !sizeInput || !slider || !note || !placement || !caption || !label || !figureCheck || !centerCheck || !insertButton || !graphicButton) return;

  let sourcePath: string | null = null;
  /** The path in the LaTeX being edited, until another image is chosen. */
  let keptPath: string | null = null;
  let previewUrl: string | null = null;
  /** The options in the LaTeX being edited, and the size that the field showed for them. */
  let kept: { options: string; size: string } | null = null;
  let isSizeChosen = options.original !== undefined;
  const showSize = (percent: number | null): void => {
    sizeInput.value = percent === null ? '' : String(percent);
    slider.value = String(percent ?? SIZE);
  };
  sizeInput.addEventListener('input', () => {
    isSizeChosen = true;
    if (sizeInput.value) slider.value = sizeInput.value;
  });
  slider.addEventListener('input', () => {
    isSizeChosen = true;
    sizeInput.value = slider.value;
  });

  const close = (): void => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown, true);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };

  const setEnabled = (enabled: boolean): void => {
    insertButton.disabled = !enabled;
    graphicButton.disabled = !enabled;
  };

  const showPreview = async (filePath: string, name: string): Promise<HTMLImageElement> => {
    const data = await window.aktext.readBinaryFile(filePath);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const bytes = new Uint8Array(data);
    previewUrl = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: mimeFor(name) }));

    drop.classList.add('has-image');
    drop.innerHTML = '';
    const image = document.createElement('img');
    image.src = previewUrl;
    image.alt = name;
    drop.appendChild(image);
    return image;
  };

  const choose = async (): Promise<void> => {
    try {
      const picked = await window.aktext.pickImage();
      if (!picked) return;
      const image = await showPreview(picked.path, picked.name);
      if (options.isSlide && !isSizeChosen) {
        await image.decode().catch(() => undefined); // the preview says so itself
        const share = 0.4 * image.naturalWidth / (image.naturalHeight || 1);
        showSize(share > 0 && share < SIZE / 100 ? Math.max(1, Math.round(share * 100)) : SIZE);
      }
      sourcePath = picked.path;
      keptPath = null;

      const base = picked.name.replace(/\.[^.]+$/, '');
      if (label && !label.value.trim()) label.value = `fig:${sanitizeLabel(base)}`;
      if (caption && !caption.value.trim()) caption.value = '';
      meta.textContent = picked.path;
      setEnabled(true);
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const buildLatex = (wrapInFigure: boolean, relative: string): string => {
    if (!relative) return '';
    // Not touched: it stays as it was written, also when that is no percentage.
    const settings = kept && sizeInput.value === kept.size ? kept.options : withPercent(kept?.options ?? '', Number(sizeInput.value));
    const include = `\\includegraphics${settings && `[${settings}]`}{${relative}}`;
    if (!wrapInFigure) return include;

    const lines: string[] = [];
    lines.push(`\\begin{figure}${placement.value && `[${placement.value}]`}`);
    if (centerCheck.checked) lines.push('  \\centering');
    lines.push(`  ${include}`);
    const captionText = namedSigns(caption.value.trim());
    if (captionText) lines.push(`  \\caption{${captionText}}`);
    const labelText = sanitizeLabel(label.value);
    if (labelText) lines.push(`  \\label{${labelText}}`);
    lines.push('\\end{figure}');
    return lines.join('\n');
  };

  const doInsert = async (wrapInFigure: boolean): Promise<void> => {
    if (!sizeInput.reportValidity()) return; // says what is wrong with it
    if (!sourcePath && !keptPath) {
      await choose();
      if (!sourcePath) return;
    }
    try {
      const imported = keptPath || !sourcePath ? null : await window.aktext.importImage(sourcePath, options.projectPath, options.documentFolder);
      const relativePath = keptPath ?? imported?.relativePath;
      if (!relativePath) {
        toast('Open a project before inserting an image.', 'error');
        return;
      }
      const latex = buildLatex(wrapInFigure, relativePath);
      if (!latex) {
        toast('Could not build the LaTeX snippet.', 'error');
        return;
      }
      options.onInsert(latex);
      toast(`${options.original === undefined ? 'Inserted' : 'Updated'} ${relativePath}`);
      close();
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  drop.addEventListener('click', () => { void choose(); });
  drop.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      void choose();
    }
  });
  overlay.querySelector('[data-image-action="choose"]')?.addEventListener('click', (event) => {
    event.stopPropagation();
    void choose();
  });
  overlay.querySelector('[data-image-action="cancel"]')?.addEventListener('click', close);
  overlay.querySelector('.dialog-close')?.addEventListener('click', close);
  insertButton.addEventListener('click', () => { void doInsert(figureCheck.checked); });
  graphicButton.addEventListener('click', () => { void doInsert(false); });
  overlay.addEventListener('mousedown', (event) => { if (event.target === overlay) close(); });

  const showWrapped = (): void => {
    const wrapped = figureCheck.checked;
    caption.disabled = !wrapped;
    label.disabled = !wrapped;
    placement.disabled = !wrapped;
    centerCheck.disabled = !wrapped;
  };
  figureCheck.addEventListener('change', showWrapped);

  document.addEventListener('keydown', onKeyDown, true);
  drop.focus();
  if (options.original === undefined) {
    void choose();
    return;
  }

  const { original } = options;
  const graphic = /\\includegraphics(?:\[([^\]]*)\])?\{([^}]*)\}/.exec(original);
  const float = readFloat(original);
  figureCheck.checked = original.startsWith('\\begin{figure}');
  centerCheck.checked = original.includes('\\centering');
  if (figureCheck.checked) {
    const place = float.placement.slice(1, -1);
    // Written by hand, such as [htbp].
    if (!PLACES.some(([letter]) => letter === place)) placement.add(new Option(place ? `As it is: ${place}` : 'LaTeX chooses', place));
    placement.value = place;
  }
  // This dialog keeps the LaTeX in a caption: only signs such as α get their name.
  caption.value = typedSigns(original.split('\n').map((line) => inBraces(line.trim(), '\\caption')).find((found) => found !== null) ?? '');
  label.value = float.label;
  const size = readSize(graphic?.[1] ?? '');
  sizeInput.max = String(Math.max(100, size.percent ?? 0));
  showSize(size.percent);
  sizeInput.required = size.percent !== null;
  kept = { options: graphic?.[1] ?? '', size: sizeInput.value };
  note.hidden = size.percent !== null;
  note.textContent = size.written ? `Its size is ${size.written} now. Type a percentage to change it.` : 'It has its own size now. Type a percentage to change it.';
  keptPath = graphic?.[2] ?? '';
  const changed = changedLine(original, buildLatex(figureCheck.checked, keptPath));
  if (changed !== null) {
    close();
    refuseOriginal('Image', changed);
    return;
  }
  showWrapped();
  setEnabled(true);
  meta.textContent = keptPath;
  const absolutePath = `${options.documentFolder ?? options.projectPath}/${keptPath}`;
  void showPreview(absolutePath, keptPath).catch(() => { meta.textContent = `${keptPath} (AKTeX cannot find this file)`; });
}
