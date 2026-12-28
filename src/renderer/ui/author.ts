// AKTeX — asks for the name and the email address that Git writes in each version.
import type { Author } from '../../main/git';
import { askName } from './name-prompt';
import { toast } from './toast';

/** `confirm` is the last button. Returns whether Git knows the author now. */
export async function askAuthor(confirm: string, { name, email }: Author = { name: '', email: '' }): Promise<boolean> {
  const title = 'Who saves these versions?';
  const newName = await askName({ title, label: 'Your name', value: name, confirm: 'Next', hint: 'Git writes your name and email address in each version. They stay on this PC, unless you share the history.' });
  const newEmail = newName && await askName({ title, label: 'Email', value: email, confirm, hint: 'For all your projects on this PC. Versions that you saved before keep what they have.' });
  if (!newName || !newEmail) return false;
  const problem = await window.aktext.setVersionAuthor({ name: newName, email: newEmail });
  if (problem) toast(`Could not keep your name. ${problem}`, 'error', 8000);
  return !problem;
}
