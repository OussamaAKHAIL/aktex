// AKTeX — shows a picture in the editor pane, in place of the text.
import { mimeFor } from './image-insert';

let shownUrl: string | null = null;
/** Counts the requests, so a slow picture never replaces what was opened after it. */
let latest = 0;

function part<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`AKTeX could not find ${selector}.`);
  return element;
}

export function hideImage(): void {
  latest += 1;
  if (shownUrl) URL.revokeObjectURL(shownUrl);
  shownUrl = null;
  part('#image-preview img').removeAttribute('src');
  part('#image-preview').hidden = true;
  part('#editor').hidden = false;
}

export async function showImage(filePath: string): Promise<void> {
  latest += 1;
  const request = latest;
  const image = part<HTMLImageElement>('#image-preview img');
  const caption = part('#image-preview .hint');
  part('#image-preview').hidden = false;
  part('#editor').hidden = true;
  const refuse = (): void => { caption.textContent = 'AKTeX cannot show this picture. The file may be damaged or missing.'; };
  try {
    const bytes = new Uint8Array(await window.aktext.readBinaryFile(filePath));
    if (request !== latest) return;
    if (shownUrl) URL.revokeObjectURL(shownUrl);
    shownUrl = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: mimeFor(filePath) }));
    image.onload = () => { caption.textContent = `${image.naturalWidth} × ${image.naturalHeight} pixels`; };
    image.onerror = refuse;
    image.src = shownUrl;
  } catch {
    if (request === latest) refuse();
  }
}
