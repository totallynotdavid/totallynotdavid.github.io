import type { Editor } from '@tiptap/core';
import type { Save, Saved } from '../protocol.ts';
import { MOD, say, swallowEscape } from './ui.ts';

export type Target = Pick<Save, 'file' | 'start' | 'end' | 'frontmatter'>;

export interface Session {
  editor?: Editor;
  /* True once the session holds a change a close would drop. */
  dirty: () => boolean;
  restore: () => void;
}

/* One block at a time. A load carries a token, and a load whose token is no
   longer current is dropped when it returns. */
type State =
  | { kind: 'idle' }
  | { kind: 'loading'; element: HTMLElement; token: number }
  | { kind: 'open' | 'saving'; element: HTMLElement; session: Session };

let state: State = { kind: 'idle' };
let tokens = 0;
let tint: HTMLElement | undefined;

/* Starts a load of the block and answers its token. A click on the block
   that is loading or open does nothing. A click on another block switches to
   it only when the open one holds no change. */
export function begin(element: HTMLElement): number | undefined {
  if (state.kind === 'saving') return;
  if (state.kind !== 'idle' && state.element === element) return;
  if (state.kind === 'open' && state.session.dirty()) {
    say(`Save with ${MOD}+Enter, or press Esc to drop the change.`);
    state.session.editor?.commands.focus();
    return;
  }

  close();
  const token = ++tokens;
  state = { kind: 'loading', element, token };
  highlight(element);
  return token;
}

export function isCurrent(token: number): boolean {
  return state.kind === 'loading' && state.token === token;
}

export function opened(element: HTMLElement, session: Session): void {
  state = { kind: 'open', element, session };
}

/* Tints the block under the pointer, unless it is the one open. */
export function hover(element: HTMLElement | undefined): void {
  const shown =
    (state.kind === 'open' || state.kind === 'saving') &&
    state.element === element;
  highlight(shown ? undefined : element);
}

/* One tint box over the text of the block. A block with a background or
   border of its own, such as a code block, is tinted whole; any other is
   tinted on its content box, so its padding does not show. */
function highlight(element: HTMLElement | undefined): void {
  if (state.kind === 'loading' && element !== state.element) return;

  tint ??= Object.assign(document.createElement('div'), {
    className: 'post-editor-hover',
  });
  if (!tint.isConnected) document.body.append(tint);

  tint.hidden = !element;
  if (!element) return;

  const rect = element.getBoundingClientRect();
  const inset = insets(element);
  const top = rect.top + inset('Top');
  const left = rect.left + inset('Left');

  Object.assign(tint.style, {
    top: `${top + window.scrollY}px`,
    left: `${left + window.scrollX}px`,
    width: `${rect.right - inset('Right') - left}px`,
    height: `${rect.bottom - inset('Bottom') - top}px`,
  });
}

/* How far in from each side of the block the tint starts, past a margin of
   4px around what it covers. */
function insets(
  element: HTMLElement,
): (side: 'Top' | 'Right' | 'Bottom' | 'Left') => number {
  const style = getComputedStyle(element);
  const framed =
    style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
    Number.parseFloat(style.borderTopWidth) > 0;
  if (framed) return () => -4;

  return (side) =>
    (Number.parseFloat(style[`padding${side}`]) || 0) +
    (Number.parseFloat(style[`border${side}Width`]) || 0) -
    4;
}

export async function save(edit: Save): Promise<void> {
  if (state.kind !== 'open') return;

  const was = state;
  state = { ...was, kind: 'saving' };

  const result = await post(edit);
  if (state.kind !== 'saving' || state.session !== was.session) return;

  if ('error' in result) {
    state = was;
    return say(`Not saved: ${result.error}.`);
  }

  /* A write reloads the page; until then the block stays as it is. */
  if (result.changed) say('Saved.');
  else close();
}

/* A failed request answers as an error, as the server's refusal does. */
function post(edit: Save): Promise<Saved> {
  return fetch('/__editor/block', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(edit),
  })
    .then((response) => response.json() as Promise<Saved>)
    .catch((error: unknown) => ({ error: String(error) }));
}

/* Closes the open block and drops a load in flight, whose token is then no
   longer current. */
export function close(): void {
  if (state.kind === 'open' || state.kind === 'saving') {
    state.session.editor?.destroy();
    state.session.restore();
  }
  state = { kind: 'idle' };
  highlight(undefined);
}

/* Capture: the hard break binds Mod-Enter too, and ProseMirror would take
   the key before it bubbled here. */
export function keys(host: HTMLElement, actions: Actions): void {
  host.addEventListener(
    'keydown',
    (event) => {
      const run = actionOf(event, actions);
      if (!run) return;

      event.preventDefault();
      event.stopPropagation();
      run();
    },
    true,
  );
}

interface Actions {
  save: () => void;
  link?: () => void;
}

/* Escape closes, Mod-Enter saves and Mod-K links. */
function actionOf(
  event: KeyboardEvent,
  actions: Actions,
): (() => void) | undefined {
  const mod = event.metaKey || event.ctrlKey;

  if (event.key === 'Escape') {
    swallowEscape();
    return close;
  }
  if (event.key === 'Enter' && mod) return actions.save;
  if (event.key.toLowerCase() === 'k' && mod) return actions.link;
}
