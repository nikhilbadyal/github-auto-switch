const TOAST_ID = 'gas-toast';
const COVER_ID = 'gas-cover';
const TOAST_MS = 6000;

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function hideToast(): void {
  clearTimeout(toastTimer);
  document.getElementById(TOAST_ID)?.remove();
}

export function showToast(text: string, { sticky = false } = {}): void {
  hideToast();
  const box = document.createElement('div');
  box.id = TOAST_ID;
  box.setAttribute('role', 'status');
  box.textContent = text;
  Object.assign(box.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    zIndex: '2147483647',
    maxWidth: '360px',
    padding: '10px 14px',
    borderRadius: '6px',
    background: '#1f2328',
    color: '#ffffff',
    border: '1px solid #59636e',
    font: '14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  });
  document.documentElement.append(box); // outside <body>, which is hidden during a switch
  if (!sticky) toastTimer = setTimeout(hideToast, TOAST_MS);
}

/** Hides the page while switching, so the 404 is not shown on the way to the real page. */
export function cover(): void {
  if (document.getElementById(COVER_ID)) return;
  const style = document.createElement('style');
  style.id = COVER_ID;
  style.textContent = 'body { visibility: hidden !important; }';
  document.documentElement.append(style);
}

export const uncover = (): void => document.getElementById(COVER_ID)?.remove();
