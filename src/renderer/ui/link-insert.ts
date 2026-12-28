// AKTeX — inserts a link: the address itself, or words to click on.
import { braceDepth } from '../editor/places';
import { linkAddress, linkLatex, readLink } from '../editor/links';
import { InsertTarget, openInsertDialog } from './insert-dialog';
import { COLORS } from './text-style';

const DEFAULT_COLOR = '#0000ff';

/** `selected` is the text that becomes a link, if any. */
export function openLinkInserter(target: InsertTarget, selected = ''): void {
  const dialog = openInsertDialog({
    ...target,
    id: 'link-inserter',
    name: 'Link',
    isEmpty: () => !address.value.trim(),
    body: `
      <div class="field" style="margin-bottom:11px">
        <label for="link-address">Address</label>
        <input id="link-address" type="text" spellcheck="false" placeholder="https://example.com" />
      </div>
      <div class="field">
        <label for="link-text">Text to click on (optional)</label>
        <input id="link-text" type="text" placeholder="Click here" />
        <p class="hint">Leave it empty to show the address itself.</p>
      </div>
      <div class="check-row" style="margin-top:12px">
        <label><input type="checkbox" id="link-colored" checked /> Color the link</label>
        <input class="color-btn" id="link-color" type="color" value="${DEFAULT_COLOR}" aria-label="Color of the link" />
      </div>`,
    build: () => {
      if (!address.value.trim()) return { error: 'Type or paste the address of the link.' };
      const url = linkAddress(address.value);
      if (!url) return { error: 'That is not a web or email address. Example: https://example.com' };
      if (braceDepth(text.value) !== 0) return { error: 'The text has a { or } without its other half.' };
      const name = Object.keys(COLORS).find((known) => COLORS[known] === color.value);
      return { latex: linkLatex({
        address: address.value,
        text: text.value,
        color: !colored.checked ? null : name ? `{${name}}` : `[HTML]{${color.value.slice(1).toUpperCase()}}`,
      }, url) };
    },
  });
  if (!dialog) return;
  const { find } = dialog;
  const address = find<HTMLInputElement>('#link-address');
  const text = find<HTMLInputElement>('#link-text');
  const colored = find<HTMLInputElement>('#link-colored');
  const color = find<HTMLInputElement>('#link-color');

  // A selected address is the link itself; other words are what to click on.
  if (/^\S+$/.test(selected) && linkAddress(selected)) address.value = selected;
  else text.value = selected;
  colored.addEventListener('change', () => { color.disabled = !colored.checked; });
  color.addEventListener('input', () => { colored.checked = true; });
  for (const input of [address, text]) {
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.ctrlKey) return;
      event.preventDefault(); // the editor gets the focus, and would add a line
      find('[data-insert]').click();
    });
  }
  dialog.showOriginal((original) => {
    const link = readLink(original);
    const css = link?.color && (link.color.startsWith('[HTML]') ? `#${link.color.slice(7, -1).toLowerCase()}` : COLORS[link.color.slice(1, -1)]);
    if (!link || (link.color && !css)) return false;
    address.value = link.address;
    text.value = link.text;
    colored.checked = link.color !== null;
    color.disabled = !colored.checked;
    color.value = css || DEFAULT_COLOR;
    return true;
  });
  address.focus();
}
