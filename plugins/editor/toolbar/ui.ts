export const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

let toast: HTMLElement | undefined;

export function say(message: string): void {
  toast ??= Object.assign(document.createElement('div'), {
    className: 'post-editor-toast',
  });
  toast.textContent = message;
  document.body.append(toast);
  setTimeout(() => toast?.remove(), 3000);
}

/* Set by an Escape the app handles, so its keyup does not reach the toolbar,
   which closes the whole app on Escape. */
let escaping = false;

export function swallowEscape(): void {
  escaping = true;
}

export function guardEscape(): void {
  window.addEventListener(
    'keyup',
    (event) => {
      if (event.key !== 'Escape' || !escaping) return;
      escaping = false;
      event.stopImmediatePropagation();
    },
    true,
  );
}

/* A field in place is one line, as the page shows it. */
export function blockEnter(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey)
    event.preventDefault();
}
