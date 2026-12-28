// AKTeX — runs before anything is drawn, so the app never starts in the wrong colors or place.
import { restoreStyle } from './ui/theme';

restoreStyle();

// The page is drawn at the size of the maximized window. On the way there it is told the
// smaller size of the floating window for a moment, and the launch screen ignores that.
const page = document.documentElement;
if (page.hasAttribute('data-maximized')) {
  const [width, height] = [innerWidth, innerHeight];
  page.style.setProperty('--launch-width', `${width}px`);
  page.style.setProperty('--launch-height', `${height}px`);
  const onResize = (): void => {
    if (innerWidth !== width || innerHeight !== height) return;
    page.style.removeProperty('--launch-width');
    page.style.removeProperty('--launch-height');
    window.removeEventListener('resize', onResize);
  };
  window.addEventListener('resize', onResize);
}
