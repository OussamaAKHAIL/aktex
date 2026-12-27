// AKTeX — a PDF of the project in a tab of the editor pane. It is only a file to
// read: the compiled document has its own viewer, with SyncTeX, in viewer.ts.
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { toast } from '../ui/toast';
import { initTextSelection } from './text-selection';
import { outputScaleForDisplay } from './viewer';

const PADDING = 18;
/** Pages fill the pane, but small ones are not blown up more than this. */
const LARGEST_FIT = 1.6;
const [SMALLEST_ZOOM, LARGEST_ZOOM] = [0.4, 5];

interface ShownPdf {
  path: string;
  bytes: Uint8Array;
  source: PDFDocumentProxy;
  /** Size of each page at scale 1. */
  sizes: Array<{ width: number; height: number }>;
  /** Whether the user knows that the file itself cannot be read any more. */
  isOutdated: boolean;
}

/** A point in the PDF: a page, and how far down (and across) it. Holds at any size. */
interface Place {
  page: number;
  down: number;
  across: number;
}

let pane: HTMLElement | null = null;
/** Draws the pages near the visible part, and forgets the others to save memory. */
let observer: IntersectionObserver | null = null;
let shown: ShownPdf | null = null;
let pages: HTMLElement[] = [];
let zoom = 1;
let scale = 1;
let sharpenTimer: number | null = null;
/** Counts the requests, so a slow PDF never replaces what was opened after it. */
let latest = 0;
/** Where, and how large, each PDF was read, for when its tab comes back. */
const places = new Map<string, Place & { zoom: number }>();
const nearby = new Set<HTMLElement>();
const drawing = new Map<HTMLElement, RenderTask>();

function onNearby(entries: IntersectionObserverEntry[]): void {
  for (const { target, isIntersecting } of entries) {
    const page = target as HTMLElement;
    if (isIntersecting) {
      nearby.add(page);
      void draw(page);
    } else {
      nearby.delete(page);
      delete page.dataset.scale;
      drawing.get(page)?.cancel(); // a quick scroll must not wait for the pages it passed
      drawing.delete(page);
      page.replaceChildren();
    }
  }
}

function getPane(): HTMLElement {
  if (pane) return pane;
  const element = document.getElementById('pdf-tab');
  if (!element) throw new Error('AKTeX could not find #pdf-tab.');
  pane = element;
  initTextSelection(element);
  element.addEventListener('wheel', (event) => {
    if (!event.ctrlKey || !shown) return;
    event.preventDefault();
    const box = element.getBoundingClientRect();
    zoom = Math.max(SMALLEST_ZOOM, Math.min(LARGEST_ZOOM, zoom * Math.exp(-event.deltaY * 0.0015)));
    layOut(event.clientX - box.left, event.clientY - box.top);
  }, { passive: false });
  observer = new IntersectionObserver(onNearby, { root: element, rootMargin: '100% 0px' });
  new ResizeObserver(() => layOut(0, 0)).observe(element);
  return element;
}

/** The place at a point of the pane. */
function placeAt(x: number, y: number): Place {
  const element = getPane();
  const [left, top] = [element.scrollLeft + x, element.scrollTop + y];
  let index = 0;
  while (index + 1 < pages.length && pages[index + 1].offsetTop <= top) index += 1;
  const page = pages[index];
  return { page: index, down: (top - page.offsetTop) / page.offsetHeight, across: (left - page.offsetLeft) / page.offsetWidth };
}

function scrollTo({ page: index, down, across }: Place, x: number, y: number): void {
  const page = pages[index];
  if (page) getPane().scrollTo(page.offsetLeft + across * page.offsetWidth - x, page.offsetTop + down * page.offsetHeight - y);
}

/** For the keys that zoom: 1 is larger, -1 smaller, 0 as at first. */
export function zoomPdfTab(direction: 1 | -1 | 0): void {
  zoom = direction === 0 ? 1 : Math.max(SMALLEST_ZOOM, Math.min(LARGEST_ZOOM, zoom * 1.15 ** direction));
  layOut(getPane().clientWidth / 2, getPane().clientHeight / 2);
}

/** Follows a renamed file or folder. */
export function movePdfTab(moved: (filePath: string) => string): void {
  if (shown) shown.path = moved(shown.path);
  const entries = [...places];
  places.clear();
  entries.forEach(([filePath, place]) => places.set(moved(filePath), place));
}

/** Sizes the pages for the pane and the zoom, and keeps the text at this point in place. */
function layOut(x: number, y: number): void {
  const element = getPane();
  if (!shown || element.clientWidth === 0) return;
  // One pixel less: rounding must not make the pages too wide, which would add a scrollbar.
  const fit = (element.clientWidth - 2 * PADDING - 1) / Math.max(...shown.sizes.map(({ width }) => width));
  const before = scale;
  scale = Math.max(0.05, Math.min(fit, LARGEST_FIT) * zoom);
  const isSized = Boolean(pages[0]?.style.width);
  if (scale === before && isSized) return;
  const place = isSized ? placeAt(x, y) : null;
  pages.forEach((page, index) => {
    page.style.width = `${Math.round((shown?.sizes[index].width ?? 0) * scale)}px`;
    page.style.height = `${Math.round((shown?.sizes[index].height ?? 0) * scale)}px`;
  });
  if (place) scrollTo(place, x, y);
  // Until the size settles, the pages already drawn are only stretched.
  if (sharpenTimer !== null) window.clearTimeout(sharpenTimer);
  sharpenTimer = window.setTimeout(() => nearby.forEach((page) => { void draw(page); }), 150);
}

async function draw(page: HTMLElement): Promise<void> {
  const [current, drawnScale] = [shown, scale];
  if (!current || page.dataset.scale === String(drawnScale)) return;
  page.dataset.scale = String(drawnScale);
  let task: RenderTask | null = null;
  const isStale = (): boolean => shown !== current || page.dataset.scale !== String(drawnScale);
  try {
    const source = await current.source.getPage(pages.indexOf(page) + 1);
    if (isStale()) return;
    const sharp = source.getViewport({ scale: drawnScale * outputScaleForDisplay() });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(sharp.width);
    canvas.height = Math.ceil(sharp.height);
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas 2D context is unavailable.');
    drawing.get(page)?.cancel();
    task = source.render({ canvasContext: context, viewport: sharp });
    drawing.set(page, task);
    await task.promise;
    const textContentSource = await source.getTextContent();
    if (isStale()) return;
    const text = document.createElement('div');
    text.className = 'textLayer';
    text.style.setProperty('--scale-factor', String(drawnScale));
    page.replaceChildren(canvas, text);
    await new pdfjsLib.TextLayer({ textContentSource, container: text, viewport: source.getViewport({ scale: drawnScale }) }).render();
  } catch {
    if (!isStale()) page.textContent = 'This page could not be shown.';
  } finally {
    // A finished task still holds the picture of its page.
    if (task && drawing.get(page) === task) drawing.delete(page);
  }
}

function forget(): void {
  if (!shown) return;
  const element = getPane();
  if (element.clientHeight > 0) places.set(shown.path, { ...placeAt(0, 0), zoom });
  void shown.source.destroy();
  shown = null;
  observer?.disconnect();
  nearby.clear();
  drawing.clear();
  pages = [];
}

export function hidePdfTab(): void {
  latest += 1;
  const element = getPane();
  forget();
  element.replaceChildren();
  element.hidden = true;
}

/** Shows a PDF in place of the text, or loads it again when its file has changed. */
export async function showPdfTab(filePath: string): Promise<void> {
  latest += 1;
  const request = latest;
  const element = getPane();
  element.hidden = false;
  const editor = document.getElementById('editor');
  if (editor) editor.hidden = true;
  let task: PDFDocumentLoadingTask | null = null;
  try {
    const bytes = new Uint8Array(await window.aktext.readBinaryFile(filePath));
    const known = shown?.path === filePath ? shown.bytes : null;
    if (known && known.length === bytes.length && known.every((byte, index) => byte === bytes[index])) return;
    task = pdfjsLib.getDocument({ data: bytes.slice() }); // pdf.js keeps what it gets
    const opened = await task.promise;
    const sizes = await Promise.all(Array.from({ length: opened.numPages }, async (_item, index) => {
      const { width, height } = (await opened.getPage(index + 1)).getViewport({ scale: 1 });
      return { width, height };
    }));
    if (request !== latest) {
      void task.destroy();
      return;
    }
    forget();
    const place = places.get(filePath);
    zoom = place?.zoom ?? 1;
    shown = { path: filePath, bytes, source: opened, sizes, isOutdated: false };
    pages = sizes.map(() => {
      const page = document.createElement('div');
      page.className = 'pdf-tab-page';
      return page;
    });
    element.replaceChildren(...pages);
    layOut(0, 0);
    if (place) scrollTo(place, 0, 0);
    pages.forEach((page) => observer?.observe(page));
  } catch {
    void task?.destroy(); // else its worker keeps running
    if (request !== latest) return;
    if (shown?.path === filePath) {
      if (!shown.isOutdated) toast('AKTeX cannot read this PDF any more, so you still see the earlier one. It may be deleted, damaged or not finished yet.', 'info', 6000);
      shown.isOutdated = true;
      return;
    }
    forget();
    const problem = document.createElement('p');
    problem.className = 'hint';
    problem.textContent = 'AKTeX cannot show this PDF. The file may be damaged, protected or missing.';
    element.replaceChildren(problem);
  }
}
