// AKTeX — text files as the renderer sees them: always LF between the lines. A file with
// the line ends of Windows (CRLF) gets them back when it is written.
import { isUtf8 } from 'buffer';

export type OpenedFile = { text: string; isUtf8: boolean } | { error: string };

/** Larger files would freeze the editor. */
const LARGEST_TEXT = 20 * 1024 * 1024;

/** Why a file of this size cannot be opened, or null. */
export function sizeProblem(size: number): string | null {
  return size > LARGEST_TEXT ? 'it is larger than 20 MB' : null;
}

/** For a tab. Any format opens, as long as it really is text. */
export function openText(bytes: Buffer): OpenedFile {
  const problem = sizeProblem(bytes.length);
  if (problem) return { error: problem };
  if (['fffe', 'feff'].includes(bytes.subarray(0, 2).toString('hex'))) return { error: 'it is saved as UTF-16. Save it as UTF-8 in Notepad, then open it again' };
  if (bytes.includes(0)) return { error: 'it is not text, a picture or a PDF' };
  return { text: toLf(bytes.toString('utf8')), isUtf8: isUtf8(bytes) };
}

export function toLf(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** `text` with the line ends that most lines of `old` have. Without it, Git sees every line as changed. */
export function withLineEndsOf(old: string, text: string): string {
  const windows = old.split('\r\n').length - 1;
  const all = old.split('\n').length - 1;
  return windows * 2 > all ? text.replace(/\n/g, '\r\n') : text;
}
