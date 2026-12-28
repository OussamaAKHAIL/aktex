// AKTeX — the size of a picture as a percentage of the width of the text, in the options of \includegraphics.
// Pure text functions: no DOM, no editor.

/** Everything that says how large it is. The others, such as angle, stay when the size changes. */
const SIZES = ['width', 'height', 'totalheight', 'scale', 'keepaspectratio'];
const SHARE = /^(\d*\.?\d*)\s*\\(textwidth|linewidth|columnwidth)$/;

export interface PictureSize {
  /** Null when it is no percentage. */
  percent: number | null;
  /** The size as it is written, or an empty text when nothing says it. */
  written: string;
}

/** The options, without cutting one such as `trim={0,1}` in two. */
function parts(options: string): string[] {
  return (options.match(/(?:[^,{]|\{[^}]*\})+/g) ?? []).map((part) => part.trim()).filter(Boolean);
}

const keyOf = (part: string): string => part.split('=')[0].trim();
const valueOf = (part: string): string => part.slice(part.indexOf('=') + 1).trim();

/** The number and the unit of a width such as `0.8\textwidth`, when nothing else changes the size. */
function shareOf(options: string): { share: number; unit: string } | null {
  const sizes = parts(options).filter((part) => SIZES.includes(keyOf(part)));
  const [, factor, unit] = sizes.length === 1 && keyOf(sizes[0]) === 'width' ? SHARE.exec(valueOf(sizes[0])) ?? [] : [];
  if (factor === undefined || factor === '.') return null;
  return { share: factor === '' ? 1 : Number(factor), unit };
}

export function readSize(options: string): PictureSize {
  const found = shareOf(options);
  return {
    percent: found && Math.round(found.share * 10_000) / 100,
    written: parts(options).filter((part) => SIZES.includes(keyOf(part))).join(', '),
  };
}

/** The options with this size in place of the old one. */
export function withPercent(options: string, percent: number): string {
  const share = Number((percent / 100).toFixed(4));
  const width = `width=${share === 1 ? '' : share}\\${shareOf(options)?.unit ?? 'textwidth'}`;
  return [width, ...parts(options).filter((part) => !SIZES.includes(keyOf(part)))].join(',');
}
