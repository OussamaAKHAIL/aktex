// AKTeX — what the parts of the Settings window are made of: a title, and rows that say what
// something is, with the buttons that change it.

export interface RowButton {
  label: string;
  onClick: () => void;
  kind?: 'primary' | 'secondary' | 'tertiary';
}

export interface Row {
  title: string;
  /** For a program: a dot before its name. */
  isFound?: boolean;
  path?: string;
  notes?: string[];
  /** Why the last change was refused, or an empty text. */
  problem?: string;
  buttons?: RowButton[];
  /** Under all of it, over the whole width. */
  content?: HTMLElement;
}

/** Does something, and returns why it was refused, if it was. */
export type Change = () => Promise<string | null | void>;

function add(parent: HTMLElement, tag: 'h3' | 'h4' | 'p' | 'div', className: string, text = ''): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

export function createPart(title: string, intro: string): HTMLElement {
  const part = document.createElement('section');
  part.setAttribute('aria-label', title);
  add(part, 'h3', '', title);
  add(part, 'p', 'hint', intro);
  return part;
}

export function createRow({ title, isFound, path, notes = [], problem = '', buttons = [], content }: Row): HTMLElement {
  const row = document.createElement('div');
  row.className = 'settings-row';
  const words = add(row, 'div', 'settings-words');
  const name = add(words, 'h4', '', title);
  if (isFound !== undefined) name.prepend(createDot(isFound));
  if (path) add(words, 'p', 'settings-path', path);
  for (const note of notes) add(words, 'p', 'hint', note);
  if (problem) add(words, 'p', 'hint error', problem).setAttribute('role', 'alert');
  if (buttons.length > 0) {
    const box = add(row, 'div', 'settings-buttons');
    for (const { label, onClick, kind = 'secondary' } of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `btn ${kind}`;
      button.textContent = label;
      button.addEventListener('click', onClick);
      box.append(button);
    }
  }
  if (content) row.append(content);
  return row;
}

/** Green for a program that was found, else the color of a warning. The words next to it say the same. */
export function createDot(isFound: boolean): HTMLElement {
  const dot = document.createElement('i');
  dot.className = `settings-dot${isFound ? '' : ' missing'}`;
  dot.setAttribute('aria-hidden', 'true');
  return dot;
}

export interface LivePart {
  element: HTMLElement;
  /** Reads everything again. */
  refresh: () => Promise<void>;
}

/**
 * A part about programs, which can change while it is open. `read` gives its rows as they are now; one that
 * takes longer comes later, or not at all. `run` makes a change with the buttons off, then shows the result.
 */
export function createLivePart(
  title: string,
  intro: string,
  read: (run: (change: Change) => void, problem: string) => Promise<Array<Row | Promise<Row | null>>>,
): LivePart {
  const element = createPart(title, intro);
  const box = add(element, 'div', 'settings-rows');
  add(box, 'p', 'hint', 'Looking…');
  let latest = 0;
  let problem = '';

  /** The words on the button that has the focus: drawing again replaces it. */
  const focused = (): string | null => (box.contains(document.activeElement) ? document.activeElement?.textContent ?? null : null);

  const refresh = async (label = focused()): Promise<void> => {
    latest += 1;
    const request = latest;
    const rows = await read(run, problem).catch((error: unknown): Row[] => [{ title: 'Something went wrong', problem: messageFor(error) }]);
    if (request !== latest) return;
    box.replaceChildren(...rows.map((row) => {
      if (!(row instanceof Promise)) return createRow(row);
      const place = document.createElement('div');
      void row.then((later) => { if (later) place.replaceWith(createRow(later)); }, () => undefined); // extra: the other rows are enough
      return place;
    }));
    if (label === null) return;
    const buttons = Array.from(box.querySelectorAll('button'));
    (buttons.find((button) => button.textContent === label) ?? buttons[0])?.focus();
  };

  const run = (change: Change): void => {
    const label = focused();
    box.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    void change().then((refused) => { problem = refused ?? ''; }, (error: unknown) => { problem = messageFor(error); }).then(() => refresh(label));
  };
  return { element, refresh: () => refresh() };
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
