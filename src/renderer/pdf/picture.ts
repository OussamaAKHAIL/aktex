// AKTeX — a page of a PDF as a picture, for the visual mode.
import * as pdfjsLib from 'pdfjs-dist';

/** The longest side in dots, so it stays sharp. */
const SIZE = 1600;

/** Its address, and how many of its dots are one pixel of the page. Revoke the address after use. */
export async function pdfPicture(data: Uint8Array, pageNumber: number): Promise<{ address: string; density: number }> {
  const task = pdfjsLib.getDocument({ data });
  try {
    const page = await (await task.promise).getPage(pageNumber);
    const { width, height } = page.getViewport({ scale: 1 });
    const scale = Math.min(6, SIZE / Math.max(width, height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [Math.ceil(viewport.width), Math.ceil(viewport.height)];
    const canvasContext = canvas.getContext('2d');
    if (!canvasContext) throw new Error('There is no canvas to draw on.');
    await page.render({ canvasContext, viewport }).promise;
    const picture = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve); });
    if (!picture) throw new Error('This page cannot be a picture.');
    return { address: URL.createObjectURL(picture), density: (scale * 72) / 96 }; // a PDF has 72 points in an inch
  } finally {
    void task.destroy(); // else its worker keeps running
  }
}
