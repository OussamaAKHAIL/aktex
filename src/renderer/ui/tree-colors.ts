// AKTeX — the colors the user gives to files and folders in the project tree.
import { isWithin, pathKey } from './filetree';

/** Readable on a dark tree. A light style darkens them with `--tree-shade`. */
export const TREE_COLORS: Record<string, string> = {
  Red: '#f0716b', Orange: '#ee9a4d', Yellow: '#e6c84f', Green: '#74c47a',
  Teal: '#4fc1b6', Blue: '#6cabf7', Purple: '#b48ff5', Pink: '#ec8bbd',
};
const KEY = 'aktex.tree.colors';

/** Color names by normalised path. */
let colors = read();

function read(): Map<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return new Map(Object.entries(saved ?? {}).filter((entry): entry is [string, string] => entry[1] in TREE_COLORS));
  } catch {
    return new Map(); // damaged or disabled: no colors
  }
}

function change(update: (latest: Map<string, string>) => void): void {
  colors = read(); // another window may have changed it
  update(colors);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(colors))); } catch { /* storage disabled */ }
}

export function treeColor(filePath: string): string | null {
  return TREE_COLORS[colors.get(pathKey(filePath)) ?? ''] ?? null;
}

export function setTreeColor(filePath: string, name: string | null): void {
  change((latest) => { if (name) latest.set(pathKey(filePath), name); else latest.delete(pathKey(filePath)); });
}

/** After a rename, or a delete when `to` is null. What is inside a folder goes with it. */
export function moveTreeColors(from: string, to: string | null): void {
  change((latest) => {
    const moved = [...latest].filter(([path]) => isWithin(path, from));
    // Also those of a file that was there before.
    for (const path of [...latest.keys()].filter((key) => isWithin(key, from) || (to !== null && isWithin(key, to)))) latest.delete(path);
    if (to !== null) moved.forEach(([key, name]) => latest.set(pathKey(to) + key.slice(pathKey(from).length), name));
  });
}
