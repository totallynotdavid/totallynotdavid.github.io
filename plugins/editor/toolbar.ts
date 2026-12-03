import { Editor, getMarkRange, type JSONContent } from '@tiptap/core';
import type { Mark, MarkType } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { isInTable, selectionCell, TableMap } from '@tiptap/pm/tables';
import { defineToolbarApp } from 'astro/toolbar';
import { extensions } from './schema.ts';
import { SmartPunctuation } from './smart.ts';

/* While the app is on, a click on a paragraph, heading, list item, code block
   or table of the post opens that block in a TipTap editor in place. A click
   on a component or the post title makes the text fields the page shows
   editable where they show, and puts the others in a panel below it.
   Mod-Enter saves to the .mdx file and Escape closes. The dev server reloads
   the page after a save. */

interface Field {
  label: string;
  value: string;
  image?: boolean;
  preview?: string;
}

type Block =
  | { ok: true; kind: 'block'; doc: JSONContent; raw: string }
  | {
      ok: true;
      kind: 'fields';
      start: number;
      end: number;
      raw: string;
      fields: Field[];
    }
  | { ok: false; reason: string };

interface Target {
  file: string;
  start: number;
  end: number;
  frontmatter: boolean;
}

interface Session {
  editor?: Editor;
  /* True once the session holds a change a close would drop. */
  dirty: () => boolean;
  restore: () => void;
}

type Upload = { name: string; data: string };

/* One block at a time. A load carries a token, and a load whose token is no
   longer current is dropped when it returns. */
type State =
  | { kind: 'idle' }
  | { kind: 'loading'; element: HTMLElement; token: number }
  | { kind: 'open' | 'saving'; element: HTMLElement; session: Session };

/* Every colour and size comes from the site's tokens in global.css, so the
   editor follows the light and dark themes. */
const STYLE = `
  .post-editor-on { --post-editor-tint: color-mix(in oklab, var(--color-text-primary) 5%, transparent); --post-editor-focus: color-mix(in oklab, var(--color-text-primary) 9%, transparent); }
  .post-editor-on [data-src] { cursor: text; }
  .post-editor-hover { position: absolute; z-index: 999; pointer-events: none; border-radius: 4px; background: var(--post-editor-tint); }
  .post-editor-hover[hidden] { display: none; }
  .post-editor-host .ProseMirror { outline: none; white-space: pre-wrap; font-feature-settings: inherit; font-variant-ligatures: inherit; }
  .post-editor-host .ProseMirror > :first-child { margin-top: 0; }
  .post-editor-host .ProseMirror > :is(p, h1, h2, h3, h4, h5, h6):first-child { padding-top: 0; }
  .post-editor-host .ProseMirror > :is(p, h1, h2, h3, h4, h5, h6):last-child { padding-bottom: 0; }
  .post-editor-host .ProseMirror:not(.prose) > * + * { padding-top: .5rem; }
  .post-editor-host .ProseMirror > h1 { padding: 4rem 0 1.5rem; overflow: hidden; }
  .post-editor-host .ProseMirror > h1::after { content: ''; display: inline-block; vertical-align: middle; width: 100%; height: 1px; margin: 0 -100% 0 .5rem; background: var(--color-border); }
  .post-editor-host hr { border: 0; padding: 0; width: 2.75rem; height: .25rem; margin: 2.5rem auto 2rem; background: radial-gradient(circle at 2px 2px, var(--color-border) 2px, transparent 2px) 0 0 / 1.25rem .25rem repeat-x; }
  .post-editor-host hr.ProseMirror-selectednode { outline: 1px solid var(--color-link-line-hover); outline-offset: .5rem; }
  .post-editor-host :is(th, td) { position: relative; min-width: 3em; }
  .post-editor-host :is(th, td) > p { margin: 0; padding: 0; }
  .post-editor-host .selectedCell::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: var(--color-selection-bg); }
  .post-editor-host a { text-decoration: underline; text-decoration-color: var(--color-link-line-hover); }
  /* Mark.astro's highlight and marker, whose scoped styles miss the editor's
     own elements. The page varies the marker's angle by its text. */
  .post-editor-host mark { color: inherit; padding: 0 .125em; margin: 0 -.125em; box-decoration-break: clone; -webkit-box-decoration-break: clone; background: linear-gradient(transparent 55%, var(--color-mark-bg) 55%); }
  @media (prefers-color-scheme: dark) { .post-editor-host mark { background: linear-gradient(transparent 55%, color-mix(in srgb, var(--color-mark-bg), transparent 75%) 55%); } }
  .post-editor-host mark[style*="--marker-color"] { padding: .1em .3em .15em .15em; margin: -.1em -.3em -.15em -.15em; border-radius: .5em .3em;
    background: linear-gradient(83deg, color-mix(in srgb, var(--marker-color), transparent 50%), color-mix(in srgb, var(--marker-color), transparent 90%) 4%, color-mix(in srgb, var(--marker-color), transparent 70%) 96%, color-mix(in srgb, var(--marker-color), transparent 30%)); }
  /* The page's selection is opaque in light mode and would hide a highlight
     the moment it is applied. */
  .post-editor-host :is(mark, mark *)::selection { background: color-mix(in oklab, var(--color-selection-bg) 55%, transparent); }
  .footnotes .post-editor-host a { color: var(--color-link); text-decoration: none; }
  .footnotes .post-editor-host a:is([href^="http"], [href^="//"])::after { content: ''; display: inline-block; width: 14px; height: 14px; margin-left: .125rem; vertical-align: -.125em; opacity: .6; background: var(--color-text-secondary);
    mask: url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="black" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5H5C3.89543 5 3 5.89543 3 7V12C3 13.1046 3.89543 14 5 14H10C11.1046 14 12 13.1046 12 12V8.5"/><path d="M7.5 9.5L14 3M14 3V7M14 3H10"/></svg>') center / contain no-repeat; }
  @property --post-editor-size { syntax: '<length>'; inherits: true; initial-value: 0px; }
  .post-editor-host .ProseMirror, .post-editor-host .ProseMirror :not(.post-editor-smart) { --post-editor-size: 1em; }
  .post-editor-smart { font-size: 0; line-height: 0; }
  .post-editor-smart::after { content: attr(data-glyph); font-size: var(--post-editor-size); }
  .post-editor-host [data-jsx]:not(mark) { text-decoration: underline dotted var(--color-text-secondary); }
  .post-editor-host [data-source]:not(sup) { padding-inline: .25em; border-radius: .25rem; background: var(--color-surface); box-shadow: inset 0 0 0 1px var(--color-border); }
  .post-editor-host sup[data-source] { text-decoration: underline dotted; }

  .post-editor-controls, .post-editor-pop { font: inherit; font-size: var(--text-xs); line-height: var(--text-xs--line-height); letter-spacing: var(--text-xs--letter-spacing); color: var(--color-text-secondary);
    background: var(--color-background); border: 1px solid var(--color-border); box-shadow: 0 6px 20px -10px rgb(0 0 0 / .2); }
  .post-editor-host { position: relative; }
  .post-editor-dock { position: absolute; z-index: 1000; top: 100%; right: 0; margin-top: .5rem; display: flex; gap: .375rem; }
  .post-editor-dock:empty { display: none; }
  .post-editor-dock.beside { left: calc(100% + 1.5rem); right: auto; margin-top: 0; }
  .post-editor-controls { width: fit-content; display: flex; gap: .125rem; align-items: center; padding: .1875rem; border-radius: .5rem; user-select: none; }
  .post-editor-controls[hidden] { display: none; }
  .post-editor-float { position: absolute; z-index: 1001; }
  .post-editor-new { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  .post-editor-new :where(input) { all: unset; flex: 1; min-width: 0; color: var(--color-text-primary); }
  .post-editor-new input::placeholder { color: var(--color-text-secondary); }
  .post-editor-bubble [aria-pressed=true] { background: var(--color-surface); color: var(--color-text-primary); }
  .post-editor-bubble [data-mark=bold] { font-weight: 700; }
  .post-editor-bubble [data-mark=italic] { font-style: italic; }
  .post-editor-bubble [data-mark=strike] { text-decoration: line-through; }
  .post-editor-bubble [data-mark=code] { font-family: var(--font-mono); }
  .post-editor-controls label { padding-inline: .375rem .125rem; }
  :is(.post-editor-controls, .post-editor-pop) :is(button, input, textarea, .pick) { all: unset; box-sizing: border-box; padding: .25rem .5rem; border-radius: .3125rem; cursor: pointer; }
  :is(.post-editor-controls, .post-editor-pop) :is(button, .pick) { white-space: nowrap; }
  :is(.post-editor-controls, .post-editor-pop) :is(button, .pick):hover { background: var(--color-surface); color: var(--color-text-primary); }
  :is(.post-editor-controls, .post-editor-pop) :is(input, textarea) { cursor: text; color: var(--color-text-primary); background: var(--color-surface); }
  :is(.post-editor-controls, .post-editor-pop) :is(input, textarea):focus { box-shadow: inset 0 0 0 1px var(--color-link-line-hover); }
  :is(.post-editor-controls, .post-editor-pop) :is(input, textarea)::placeholder { color: var(--color-text-secondary); }
  .post-editor-controls input { width: 7rem; }
  .post-editor-controls input.wide { width: 18rem; }

  .post-editor-pop { position: absolute; z-index: 1000; padding: .75rem; display: grid; gap: .625rem; border-radius: .75rem; }
  .post-editor-pop.compact { padding: .1875rem .1875rem .1875rem .625rem; border-radius: .5rem; }
  .post-editor-pop label { display: grid; gap: .25rem; }
  .post-editor-pop textarea { width: 100%; font-size: var(--text-sm); line-height: var(--text-sm--line-height); white-space: pre-wrap; overflow-wrap: anywhere; }
  .post-editor-pop .image { display: flex; gap: .75rem; align-items: center; }
  .post-editor-pop img { height: 4.5rem; width: auto; border-radius: .375rem; box-shadow: inset 0 0 0 1px var(--color-border); }
  .post-editor-pop code { all: unset; font-family: var(--font-mono); color: var(--color-text-primary); overflow-wrap: anywhere; }
  .post-editor-pop input[type=file] { display: none; }
  .post-editor-pop .actions { display: flex; gap: .25rem; justify-content: flex-end; }
  .post-editor-pop button[type=submit] { background: var(--color-text-primary); color: var(--color-background); }
  .post-editor-pop button[type=submit]:hover { background: var(--color-text-primary); color: var(--color-background); opacity: .85; }

  .post-editor-drop { position: absolute; z-index: 1000; cursor: pointer; transition: background-color .15s; }
  .post-editor-drop:is(:hover, .over) { background: rgb(0 0 0 / .3); }
  .post-editor-drop .post-editor-controls { position: absolute; top: .75rem; left: .75rem; padding: .25rem .5rem; color: var(--color-text-primary); }
  .post-editor-drop input { display: none; }

  /* The tint sits on the text itself, line by line, so a field's padding
     does not show. */
  .post-editor-inline, .post-editor-note { outline: none; background: var(--post-editor-tint); box-shadow: 0 0 0 4px var(--post-editor-tint); border-radius: 2px; box-decoration-break: clone; -webkit-box-decoration-break: clone; cursor: text; user-select: text; -webkit-user-select: text; }
  :is(.post-editor-inline, .post-editor-note):focus { background: var(--post-editor-focus); box-shadow: 0 0 0 4px var(--post-editor-focus); }
  .post-editor-note { position: absolute; z-index: 1000; font-family: var(--font-cursive); font-size: var(--text-note); line-height: var(--text-note--line-height); color: var(--color-text-note); }
  .post-editor-note:empty::before { content: attr(data-placeholder); color: var(--color-text-secondary); }

  .post-editor-toast { position: fixed; left: 50%; bottom: 5rem; transform: translateX(-50%); z-index: 2147483646; padding: .5rem .875rem; border-radius: .5rem;
    background: var(--color-text-primary); color: var(--color-background); font-size: var(--text-xs); line-height: var(--text-xs--line-height); }
`;

/* What the app adds to the page; a click there is not a click on a block. */
const OWN =
  'astro-dev-toolbar, .post-editor-host, .post-editor-pop, .post-editor-inline, .post-editor-note, .post-editor-new, .post-editor-drop';

/* The children of a list item that end its first paragraph: a nested list or
   block stays on the page while the paragraph before it is edited. */
const BLOCK_TAGS = new Set([
  'UL',
  'OL',
  'P',
  'BLOCKQUOTE',
  'PRE',
  'DIV',
  'TABLE',
  'FIGURE',
]);

/* Annotation.astro moves its comment beside the text above this width. */
const WIDE_PX = 1080;

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

let state: State = { kind: 'idle' };
let tokens = 0;
let toast: HTMLElement | undefined;
let hover: HTMLElement | undefined;
/* Set by the Escape that closes an editor, so its keyup does not reach the
   toolbar, which closes the whole app on Escape. */
let escaping = false;

export default defineToolbarApp({
  init(_canvas, app) {
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);
    window.addEventListener(
      'keyup',
      (event) => {
        if (event.key !== 'Escape' || !escaping) return;
        escaping = false;
        event.stopImmediatePropagation();
      },
      true,
    );
    let removeRow: (() => void) | undefined;
    app.onToggled(({ state: on }) => {
      document.documentElement.classList.toggle('post-editor-on', on);
      if (on) {
        tagTitle();
        document.addEventListener('click', onClick, true);
        document.addEventListener('mouseover', onHover, true);
        removeRow = newPostRow();
      } else {
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('mouseover', onHover, true);
        close();
        highlight(undefined);
        removeRow?.();
        sessionStorage.removeItem(NEW_POST);
      }
    });
    /* The dev server reloads the index, then the new post twice, once it has
       seen the file. The reloaded index finishes the move, and each reload of
       the post within the window turns the app on again. */
    const target = newPost();
    if (target === location.pathname) app.toggleState({ state: true });
    else if (target) openPost(target);
  },
});

const NEW_POST = 'post-editor-new-post';
const NEW_POST_WINDOW = 10_000;

/* The path of the post just created, until the window ends. */
function newPost(): string | undefined {
  const [url, at] = (sessionStorage.getItem(NEW_POST) ?? '').split(' ');
  if (url && Date.now() - Number(at) < NEW_POST_WINDOW) return url;
  sessionStorage.removeItem(NEW_POST);
}

async function openPost(url: string): Promise<void> {
  await reachable(url);
  location.href = url;
}

/* On a post index, a row at the top of the list, shaped like the post it
   makes: the title is typed where titles show, beside today's date. Enter
   writes the draft and opens it. The classes are PostList.astro's. */
function newPostRow(): (() => void) | undefined {
  const list = document.querySelector<HTMLElement>('[data-posts]');
  const lang = list?.dataset.posts;
  if (!list || !lang) return;
  const now = new Date();
  const year = `${now.getFullYear()}`;
  const row = Object.assign(document.createElement('form'), {
    className: 'post-editor-new',
  });
  const title = Object.assign(document.createElement('input'), {
    className: 'post-editor-inline',
    placeholder: 'New post',
    title: 'Type a title and press Enter',
  });
  const date = Object.assign(document.createElement('time'), {
    className:
      'text-text-secondary flex shrink-0 items-center gap-0.5 tracking-tighter tabular-nums opacity-80',
  });
  const two = (value: number) =>
    Object.assign(document.createElement('span'), {
      textContent: `${value}`.padStart(2, '0'),
    });
  const slash = Object.assign(document.createElement('span'), {
    className: 'opacity-50',
    textContent: '/',
  });
  date.append(two(now.getDate()), slash, two(now.getMonth() + 1));
  row.append(title, date);

  const added: Element[] = [row];
  const group = list.querySelector(`[data-year="${year}"]`);
  if (group?.lastElementChild) group.lastElementChild.prepend(row);
  else {
    const fresh = Object.assign(document.createElement('div'), {
      className: 'flex gap-8',
    });
    const label = Object.assign(document.createElement('div'), {
      className: 'text-text-secondary w-16 shrink-0 font-medium',
      textContent: year,
    });
    const column = Object.assign(document.createElement('div'), {
      className: 'flex flex-1 flex-col gap-2',
    });
    column.append(row);
    fresh.append(label, column);
    const rule = Object.assign(document.createElement('hr'), {
      className: 'border-border border-t',
    });
    list.prepend(fresh, ...(list.children.length ? [rule] : []));
    added.splice(0, 1, fresh, rule);
  }

  title.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    escaping = true;
    title.value = '';
    title.blur();
  });
  row.addEventListener('submit', async (event) => {
    event.preventDefault();
    const response = await fetch('/__editor/post', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lang, title: title.value }),
    });
    const result = (await response.json()) as { url?: string; error?: string };
    if (!result.url) return say(`Not created: ${result.error}.`);
    say('Created. Opening it…');
    sessionStorage.setItem(NEW_POST, `${result.url} ${Date.now()}`);
    await openPost(result.url);
  });
  return () => {
    for (const each of added) each.remove();
  };
}

/* The dev server adds the page once it has seen the new file. */
async function reachable(url: string): Promise<void> {
  for (let tries = 0; tries < 20; tries++) {
    if ((await fetch(url, { method: 'HEAD' })).ok) return;
    await new Promise((done) => setTimeout(done, 250));
  }
}

/* The title comes from the frontmatter, which the page does not tag. */
function tagTitle(): void {
  const file =
    document.querySelector<HTMLElement>('[data-src-file]')?.dataset.srcFile;
  const title = document.querySelector<HTMLElement>('header h1');
  if (!file || !title || title.dataset.src) return;
  Object.assign(title.dataset, { srcFile: file, src: '0-0', frontmatter: '' });
}

/* The block under the pointer, unless it is the app's own UI. */
function blockAt(target: EventTarget | null): HTMLElement | undefined {
  if (!(target instanceof Element) || target.closest(OWN)) return;
  return target.closest<HTMLElement>('[data-src]') ?? undefined;
}

function onClick(event: MouseEvent): void {
  const element = blockAt(event.target);
  if (!element) return;
  event.preventDefault();
  event.stopPropagation();
  request(element, event.target as HTMLElement);
}

/* A click on the block that is loading or open does nothing. A click on
   another block switches to it only when the open one holds no change. */
function request(element: HTMLElement, clicked: HTMLElement): void {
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
  load(element, clicked, token).catch((error: unknown) => {
    if (current(token)) close();
    say(`Not opened: ${error}.`);
  });
}

function current(token: number): boolean {
  return state.kind === 'loading' && state.token === token;
}

async function load(
  element: HTMLElement,
  clicked: HTMLElement,
  token: number,
): Promise<void> {
  const [start = 0, end = 0] = (element.dataset.src ?? '')
    .split('-')
    .map(Number);
  const target: Target = {
    file: element.dataset.srcFile ?? '',
    start,
    end,
    frontmatter: 'frontmatter' in element.dataset,
  };
  const query = new URLSearchParams({
    file: target.file,
    start: `${start}`,
    end: `${end}`,
  });
  if (target.frontmatter) query.set('frontmatter', '');
  const block = (await (
    await fetch(`/__editor/block?${query}`)
  ).json()) as Block;
  if (!current(token)) return;
  state = { kind: 'idle' };
  highlight(undefined);
  if (!block.ok)
    return say(`This block can't be edited here: ${block.reason}.`);
  const session =
    block.kind === 'fields'
      ? openFields(
          element,
          clicked,
          { ...target, start: block.start, end: block.end },
          block,
        )
      : openEditor(element, target, block);
  state = { kind: 'open', element, session };
}

/* One tint box over the text of the block under the pointer. A block with a
   background or border of its own, such as a code block, is tinted whole; any
   other is tinted on its content box, so its padding does not show. */
function onHover(event: MouseEvent): void {
  const element = blockAt(event.target);
  const shown =
    (state.kind === 'open' || state.kind === 'saving') &&
    state.element === element;
  highlight(shown ? undefined : element);
}

function highlight(element: HTMLElement | undefined): void {
  if (state.kind === 'loading' && element !== state.element) return;
  hover ??= Object.assign(document.createElement('div'), {
    className: 'post-editor-hover',
  });
  if (!hover.isConnected) document.body.append(hover);
  hover.hidden = !element;
  if (!element) return;
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const framed =
    style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
    Number.parseFloat(style.borderTopWidth) > 0;
  const inset = (side: 'Top' | 'Right' | 'Bottom' | 'Left') =>
    framed
      ? -4
      : (Number.parseFloat(style[`padding${side}`]) || 0) +
        (Number.parseFloat(style[`border${side}Width`]) || 0) -
        4;
  const top = rect.top + inset('Top');
  const left = rect.left + inset('Left');
  Object.assign(hover.style, {
    top: `${top + window.scrollY}px`,
    left: `${left + window.scrollX}px`,
    width: `${rect.right - inset('Right') - left}px`,
    height: `${rect.bottom - inset('Bottom') - top}px`,
  });
}

function openEditor(
  element: HTMLElement,
  target: Target,
  block: Extract<Block, { kind: 'block' }>,
): Session {
  const { host, restore } = mount(element);
  const editor = new Editor({
    element: host,
    extensions: [...extensions, SmartPunctuation],
    content: block.doc,
    /* The page's spacing rules, for the blocks a split or `# ` makes. */
    editorProps: {
      attributes: { class: element.tagName === 'LI' ? '' : 'prose' },
    },
  });
  const submit = () =>
    save({
      ...target,
      raw: block.raw,
      doc: editor.getJSON(),
      annotate: note?.comment(),
    });
  const bar = controls(editor, block.doc.content?.[0]?.type);
  const note = annotatable(element) ? annotation(editor, submit) : undefined;
  const marks = markFields(editor);
  /* The mark bars float at the text they act on. */
  const dock = Object.assign(document.createElement('div'), {
    className: 'post-editor-dock',
  });
  for (const each of [bar, note?.bar]) if (each) dock.append(each);
  host.append(dock, bubble(editor, marks), marks);
  placeDock(dock, editor.view.dom);
  let changed = false;
  editor.on('update', () => {
    changed = true;
  });
  editor.commands.focus('end');
  keys(host, { save: submit, link: () => addLink(editor, marks) });
  return {
    editor,
    dirty: () => changed || !!note?.comment(),
    restore() {
      note?.remove();
      restore();
    },
  };
}

/* Capture: the hard break binds Mod-Enter too, and ProseMirror would take
   the key before it bubbled here. */
function keys(
  host: HTMLElement,
  actions: { save: () => void; link?: () => void },
): void {
  host.addEventListener(
    'keydown',
    (event) => {
      const mod = event.metaKey || event.ctrlKey;
      let run: (() => void) | undefined;
      if (event.key === 'Escape') {
        escaping = true;
        run = close;
      } else if (event.key === 'Enter' && mod) run = actions.save;
      else if (event.key.toLowerCase() === 'k' && mod) run = actions.link;
      if (!run) return;
      event.preventDefault();
      event.stopPropagation();
      run();
    },
    true,
  );
}

/* A field whose value the page shows is edited where it shows: text in
   place, an image by a drop on it or a click. The rest go in a panel that
   floats beside the element, so the page keeps its layout. */
function openFields(
  element: HTMLElement,
  clicked: HTMLElement,
  target: Target,
  block: Extract<Block, { kind: 'fields' }>,
): Session {
  const taken = new Set<HTMLElement>();
  const images = shownImages(element);
  const media = images[0];
  const pop = Object.assign(document.createElement('form'), {
    className: 'post-editor-pop',
  });
  const spots: { spot: HTMLElement; text: HTMLElement }[] = [];
  const restores: (() => void)[] = [];
  let upload: Upload | undefined;
  const picked = (next: Upload) => {
    upload = next;
  };
  const submit = () =>
    save({ ...target, raw: block.raw, values: values(), upload });
  /* Each field's current value. An image keeps its path; the upload
     carries the new file. */
  const readers = block.fields.map((field): (() => string) => {
    if (field.image) {
      const shown = images.shift();
      if (shown) restores.push(replaceInPlace(shown, field, picked));
      else pop.append(row(field.label, imagePicker(field, picked)));
      return () => field.value;
    }
    const spot = shownAt(element, field.value, taken);
    if (spot) {
      const { text, restore } = editInPlace(spot, submit);
      spots.push({ spot, text });
      restores.push(restore);
      return () => typed(text, field.value);
    }
    const area = textArea(field.value);
    pop.append(row(field.label, area));
    return () => area.value;
  });
  const values = () => readers.map((read) => read());
  const loaded = JSON.stringify(block.fields.map((field) => field.value));

  const rows = pop.childElementCount;
  pop.append(actions(submit));
  pop.addEventListener('submit', (event) => {
    event.preventDefault();
    submit();
  });
  keys(pop, { save: submit });
  document.body.append(pop);
  /* With no field in the panel it is only its buttons, so it sits under the
     last text field instead of beside the element. */
  const last = spots.at(-1)?.text;
  if (!rows && last) {
    pop.classList.add('compact');
    under(pop, last);
  } else
    beside(
      pop,
      target.frontmatter ? (element.closest('header') ?? element) : element,
      media && frameOf(media, element),
    );
  const first =
    spots.find(({ spot }) => spot.contains(clicked))?.text ??
    spots[0]?.text ??
    pop.querySelector('textarea');
  first?.focus();
  return {
    dirty: () => !!upload || JSON.stringify(values()) !== loaded,
    restore() {
      pop.remove();
      for (const restore of restores) restore();
    },
  };
}

function row(label: string, field: HTMLElement): HTMLElement {
  const element = document.createElement('label');
  element.append(
    Object.assign(document.createElement('span'), { textContent: label }),
    field,
  );
  return element;
}

/* A textarea that grows with its text. */
function textArea(value: string): HTMLTextAreaElement {
  const area = Object.assign(document.createElement('textarea'), {
    value,
    rows: 1,
  });
  const fit = () => {
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  };
  area.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return area;
}

/* The images the component itself shows, outside any block of its own, as
   the <picture> that holds each one when there is one. */
function shownImages(element: HTMLElement): HTMLElement[] {
  return [...element.querySelectorAll('img')]
    .filter((image) => image.closest('[data-src]') === element)
    .map((image) => image.closest('picture') ?? image);
}

/* The box the page draws around an image: the nearest rounded wrapper inside
   the component, else the image. */
function frameOf(media: HTMLElement, element: HTMLElement): HTMLElement {
  for (
    let each: HTMLElement | null = media;
    each && each !== element;
    each = each.parentElement
  )
    if (getComputedStyle(each).borderTopLeftRadius !== '0px') return each;
  return media;
}

/* The image on the page takes a file dropped on it or picked with a click,
   and shows that file until the editor closes or the page reloads. */
function replaceInPlace(
  media: HTMLElement,
  field: Field,
  picked: (upload: Upload) => void,
): () => void {
  const before = media.cloneNode(true);
  const frame = frameOf(
    media,
    media.closest<HTMLElement>('[data-src]') ?? media,
  );
  const drop = Object.assign(document.createElement('label'), {
    className: 'post-editor-drop',
  });
  const chip = Object.assign(document.createElement('span'), {
    className: 'post-editor-controls',
    textContent: 'Drop an image, or click to replace',
  });
  const file = Object.assign(document.createElement('input'), {
    type: 'file',
    accept: 'image/*',
  });
  drop.append(chip, file);
  const take = async (chosen: File | undefined) => {
    if (!chosen?.type.startsWith('image/')) return say('Drop an image file.');
    showImage(media, URL.createObjectURL(chosen));
    chip.textContent = `${chosen.name} replaces ${field.value.split('/').at(-1)}`;
    picked(await readUpload(chosen));
  };
  file.addEventListener('change', () => void take(file.files?.[0]));
  drop.addEventListener('dragover', (event) => {
    event.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('over');
    void take(event.dataTransfer?.files[0]);
  });
  /* A drop that misses the image would open the file in the tab. */
  const missed = (event: DragEvent) => event.preventDefault();
  document.addEventListener('dragover', missed);
  document.addEventListener('drop', missed);
  const place = () => {
    const rect = frame.getBoundingClientRect();
    Object.assign(drop.style, {
      top: `${rect.top + window.scrollY}px`,
      left: `${rect.left + window.scrollX}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      borderRadius: getComputedStyle(frame).borderRadius,
    });
  };
  document.body.append(drop);
  place();
  window.addEventListener('resize', place);
  return () => {
    window.removeEventListener('resize', place);
    document.removeEventListener('dragover', missed);
    document.removeEventListener('drop', missed);
    drop.remove();
    media.replaceWith(before);
  };
}

/* Shows a local file in place of the image. The page's other sizes would
   win over the new source, so they go. */
function showImage(media: HTMLElement, url: string): void {
  for (const source of media.querySelectorAll('source')) source.remove();
  const image =
    media instanceof HTMLImageElement ? media : media.querySelector('img');
  image?.removeAttribute('srcset');
  if (image) image.src = url;
}

function readUpload(file: File): Promise<Upload> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.addEventListener('load', () =>
      done({
        name: file.name,
        data: String(reader.result).replace(/^data:[^,]*,/, ''),
      }),
    );
    reader.addEventListener('error', () => fail(reader.error));
    reader.readAsDataURL(file);
  });
}

/* The element inside the component, outside any block of its own, whose
   whole text is the value. */
function shownAt(
  element: HTMLElement,
  value: string,
  taken: Set<HTMLElement>,
): HTMLElement | undefined {
  const text = value.trim();
  if (!text) return;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || taken.has(parent)) continue;
    if (parent.closest('[data-src]') !== element) continue;
    if (parent.textContent?.trim() !== text) continue;
    taken.add(parent);
    return parent;
  }
}

/* The value typed in place; text the page only spaced differently counts
   as unchanged. */
function typed(spot: HTMLElement, value: string): string {
  const text = (spot.textContent ?? '').trim();
  return text === value.trim() ? value : text;
}

/* The spot's text moves into an inline span, so the tint follows the lines
   of text and not the spot's padding. */
function editInPlace(
  spot: HTMLElement,
  submit: () => void,
): { text: HTMLElement; restore: () => void } {
  const before = [...spot.childNodes].map((node) => node.cloneNode(true));
  const text = Object.assign(document.createElement('span'), {
    className: 'post-editor-inline',
    contentEditable: 'plaintext-only',
    textContent: spot.textContent?.trim() ?? '',
  });
  text.addEventListener('keydown', blockEnter);
  keys(text, { save: submit });
  spot.replaceChildren(text);
  return { text, restore: () => spot.replaceChildren(...before) };
}

/* A field in place is one line, as the page shows it. */
function blockEnter(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey)
    event.preventDefault();
}

function actions(submit: () => void): HTMLElement {
  const row = Object.assign(document.createElement('div'), {
    className: 'actions',
  });
  const cancel = Object.assign(document.createElement('button'), {
    type: 'button',
    textContent: 'Cancel',
    title: 'Esc',
  });
  cancel.addEventListener('click', close);
  const ok = Object.assign(document.createElement('button'), {
    type: 'submit',
    textContent: 'Save',
    title: `${MOD}+Enter`,
  });
  ok.addEventListener('click', (event) => {
    event.preventDefault();
    submit();
  });
  row.append(cancel, ok);
  return row;
}

const PANEL = 288;
const GAP = 24;
/* The width the image's drop chip takes at the frame's top-left corner. */
const CHIP = 248;

/* A panel beside the element when the margin holds it, else over the
   corner of the element's image when the image is wide enough to keep its
   drop chip clear, else below the element at its width. */
function beside(
  panel: HTMLElement,
  element: HTMLElement,
  image: HTMLElement | undefined,
): void {
  const rect = element.getBoundingClientRect();
  const room = document.documentElement.clientWidth;
  let width = Math.min(rect.width, room - 32);
  let top = rect.bottom + 12;
  let left = Math.max(rect.left, 16);
  const frame = image?.getBoundingClientRect();
  if (room - rect.right >= PANEL + 2 * GAP) {
    width = PANEL;
    top = rect.top + parseFloat(getComputedStyle(element).paddingTop);
    left = rect.right + GAP;
  } else if (frame && frame.width >= PANEL + CHIP) {
    width = PANEL;
    top = frame.top + 12;
    left = frame.right - 12 - width;
  }
  panel.style.width = `${width}px`;
  Object.assign(panel.style, {
    top: `${top + window.scrollY}px`,
    left: `${Math.min(left, room - 16 - width) + window.scrollX}px`,
  });
}

/* The block's controls sit in the margin at its first line when the window
   is wide and the margin holds them. Otherwise they float under the block,
   over the next one, so the page does not move. */
function placeDock(dock: HTMLElement, text: HTMLElement): void {
  const room =
    document.documentElement.clientWidth - text.getBoundingClientRect().right;
  const wide =
    window.innerWidth > WIDE_PX && room >= dock.offsetWidth + 2 * GAP;
  dock.classList.toggle('beside', wide);
  const line = firstLine(text);
  const parent = dock.offsetParent?.getBoundingClientRect();
  const height = Number.parseFloat(getComputedStyle(text).lineHeight) || 0;
  const middle =
    line && parent
      ? line.top + line.height / 2 - parent.top
      : text.offsetTop + height / 2;
  dock.style.top = wide ? `${middle - dock.offsetHeight / 2}px` : '';
}

/* The box of the block's first character: below a code block's padding, in
   a table's first cell. */
function firstLine(text: HTMLElement): DOMRect | undefined {
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.textContent?.trim()
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP,
  });
  const node = walker.nextNode();
  if (!node) return;
  const range = document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, 1);
  return range.getClientRects()[0];
}

/* A panel of buttons only, under the field and lined up with its end. */
function under(panel: HTMLElement, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  const room = document.documentElement.clientWidth;
  const left = Math.min(
    Math.max(rect.right - panel.offsetWidth, 16),
    room - 16 - panel.offsetWidth,
  );
  Object.assign(panel.style, {
    top: `${rect.bottom + window.scrollY + 8}px`,
    left: `${left + window.scrollX}px`,
  });
}

/* Places a bar inside the host, above or below the text from `from` to
   `to`. On one line it is centred on the text; over several it starts at
   the text's start above, or ends at its end below. */
function pin(
  bar: HTMLElement,
  editor: Editor,
  from: number,
  to: number,
  side: 'above' | 'below',
): void {
  const host = bar.offsetParent?.getBoundingClientRect();
  if (!host) return;
  const start = editor.view.coordsAtPos(from);
  const end = editor.view.coordsAtPos(to);
  const width = bar.offsetWidth;
  const wanted =
    start.top === end.top
      ? (start.left + end.right - width) / 2
      : side === 'above'
        ? start.left
        : end.right - width;
  const room = document.documentElement.clientWidth;
  const left = Math.min(Math.max(wanted, 16), room - 16 - width);
  const top =
    side === 'above' ? start.top - bar.offsetHeight - 8 : end.bottom + 8;
  Object.assign(bar.style, {
    top: `${top - host.top}px`,
    left: `${left - host.left}px`,
  });
}

/* A drop on the box or a click in it picks a file, so a component whose
   image the page does not show still takes one. */
function imagePicker(
  field: Field,
  picked: (upload: Upload) => void,
): HTMLElement {
  const box = Object.assign(document.createElement('div'), {
    className: 'image',
  });
  const image = Object.assign(document.createElement('img'), {
    src: field.preview ?? '',
    alt: '',
  });
  const path = Object.assign(document.createElement('code'), {
    textContent: field.value,
  });
  const file = Object.assign(document.createElement('input'), {
    type: 'file',
    accept: 'image/*',
  });
  const pick = Object.assign(document.createElement('span'), {
    className: 'pick',
    textContent: 'Replace…',
  });
  const take = async (chosen: File | undefined) => {
    if (!chosen?.type.startsWith('image/')) return say('Drop an image file.');
    image.src = URL.createObjectURL(chosen);
    path.textContent = `${chosen.name} (replaces ${field.value})`;
    picked(await readUpload(chosen));
  };
  file.addEventListener('change', () => void take(file.files?.[0]));
  box.addEventListener('dragover', (event) => event.preventDefault());
  box.addEventListener('drop', (event) => {
    event.preventDefault();
    void take(event.dataTransfer?.files[0]);
  });
  /* The label around the box opens the file dialog on a click. */
  box.append(image, path, pick, file);
  return box;
}

/* A paragraph of the article itself, not one inside a component or list. */
function annotatable(element: HTMLElement): boolean {
  return element.tagName === 'P' && !!element.parentElement?.matches('.prose');
}

/* An Annotate button. It opens a note where the annotation's comment will
   show, and a save wraps the paragraph in an <Annotation> with that note. */
function annotation(
  editor: Editor,
  submit: () => void,
): { bar: HTMLElement; comment: () => string | undefined; remove: () => void } {
  const bar = Object.assign(document.createElement('div'), {
    className: 'post-editor-controls',
  });
  bar.addEventListener('mousedown', (event) => event.preventDefault());
  const button = Object.assign(document.createElement('button'), {
    type: 'button',
    textContent: 'Annotate',
  });
  bar.append(button);
  let note: HTMLElement | undefined;
  const place = () => {
    if (!note) return;
    const rect = editor.view.dom.getBoundingClientRect();
    const page = document.documentElement.clientWidth;
    const wide = window.innerWidth > WIDE_PX;
    const width = wide ? Math.min(256, page - rect.right - 48) : 256;
    note.style.width = `${width}px`;
    /* Wide, the note is centred on the paragraph as the comment will be,
       but never over the controls above it in the margin. */
    const below = bar.getBoundingClientRect().bottom;
    const top = wide
      ? Math.max(rect.top + (rect.height - note.offsetHeight) / 2, below + 12)
      : below + 24;
    Object.assign(note.style, {
      left: `${window.scrollX + (wide ? rect.right + 32 : rect.left + (rect.width - width) / 2)}px`,
      top: `${window.scrollY + top}px`,
      textAlign: wide ? 'left' : 'center',
    });
  };
  const remove = () => {
    note?.remove();
    note = undefined;
    button.textContent = 'Annotate';
  };
  button.addEventListener('click', () => {
    if (note) {
      remove();
      editor.commands.focus();
      return;
    }
    note = Object.assign(document.createElement('div'), {
      className: 'post-editor-note',
      contentEditable: 'plaintext-only',
    });
    note.dataset.placeholder = 'Write the note';
    note.addEventListener('keydown', blockEnter);
    keys(note, { save: submit });
    document.body.append(note);
    button.textContent = 'Remove note';
    place();
    note.focus();
  });
  editor.on('transaction', place);
  return {
    bar,
    comment: () => (note ? (note.textContent ?? '') : undefined),
    remove,
  };
}

/* Puts the editor where the block is and hides the block. A list item
   hides only its text before the first nested block. */
function mount(element: HTMLElement): {
  host: HTMLElement;
  restore: () => void;
} {
  const host = document.createElement('div');
  host.className = 'post-editor-host';
  if (element.tagName !== 'LI') {
    /* A code block sits in a wrapper that holds its copy button, and a
       heading in one that draws its rule. */
    const shown = element.closest<HTMLElement>('code-block') ?? frame(element);
    /* The page's spacing rules match the block's tag and position, which the
       host does not share. A text block's padding moves to the host too; a
       code block or table keeps its own inside the editor. */
    const box = getComputedStyle(shown);
    const own = getComputedStyle(element);
    const text = element.tagName === 'P' || /^H\d$/.test(element.tagName);
    for (const side of ['Top', 'Bottom'] as const) {
      /* The wrapper has no border or padding, so the block's margin collapses
         through it and the larger of the two shows. */
      const margin = (style: CSSStyleDeclaration) =>
        Number.parseFloat(style[`margin${side}`]) || 0;
      host.style[`margin${side}`] = `${Math.max(margin(box), margin(own))}px`;
      if (text) host.style[`padding${side}`] = box[`padding${side}`];
    }
    shown.after(host);
    /* Inline: a display class such as Tailwind's `block` beats `hidden`. */
    shown.style.setProperty('display', 'none');
    return {
      host,
      restore() {
        host.remove();
        shown.style.removeProperty('display');
      },
    };
  }
  const held = document.createElement('span');
  held.hidden = true;
  let child = element.firstChild;
  while (
    child &&
    !(child instanceof HTMLElement && BLOCK_TAGS.has(child.tagName))
  ) {
    const next = child.nextSibling;
    held.append(child);
    child = next;
  }
  if (child instanceof HTMLParagraphElement && !held.textContent?.trim())
    held.append(child);
  element.prepend(held, host);
  return {
    host,
    restore() {
      host.remove();
      held.replaceWith(...held.childNodes);
    },
  };
}

/* A heading's wrapper, such as H1.astro's, holds no text of its own. The
   editor draws the same rule, so the whole wrapper hides. */
function frame(element: HTMLElement): HTMLElement {
  const parent = element.parentElement;
  const heading = /^H\d$/.test(element.tagName);
  if (
    heading &&
    parent &&
    !parent.matches('.prose') &&
    parent.textContent?.trim() === element.textContent?.trim()
  )
    return parent;
  return element;
}

type Align = 'left' | 'center' | 'right' | null;
const ALIGNS: Align[] = [null, 'left', 'center', 'right'];

const TABLE_ACTIONS: [string, (editor: Editor) => boolean][] = [
  ['+ row', (editor) => editor.chain().focus().addRowAfter().run()],
  ['− row', (editor) => editor.chain().focus().deleteRow().run()],
  ['+ column', (editor) => editor.chain().focus().addColumnAfter().run()],
  ['− column', (editor) => editor.chain().focus().deleteColumn().run()],
];

/* The controls a table or code block needs beyond typing: rows, columns and
   alignment for a table, the language for a code block. */
function controls(editor: Editor, type?: string): HTMLElement | undefined {
  if (type !== 'table' && type !== 'codeBlock') return;
  const bar = Object.assign(document.createElement('div'), {
    className: 'post-editor-controls',
  });
  /* A press on a button would move focus, and the selection, out of the
     table. */
  bar.addEventListener('mousedown', (event) => {
    if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
  });

  if (type === 'codeBlock') {
    const input = Object.assign(document.createElement('input'), {
      id: 'post-editor-language',
      placeholder: 'none',
      value: editor.state.doc.firstChild?.attrs.language ?? '',
    });
    const label = Object.assign(document.createElement('label'), {
      htmlFor: input.id,
      textContent: 'language',
    });
    bar.append(label);
    input.addEventListener('input', () =>
      editor.commands.command(({ tr }) => {
        tr.setNodeAttribute(0, 'language', input.value.trim() || null);
        return true;
      }),
    );
    bar.append(input);
    return bar;
  }

  const button = (label: string, run: () => void) => {
    const element = Object.assign(document.createElement('button'), {
      type: 'button',
      textContent: label,
    });
    element.addEventListener('click', run);
    bar.append(element);
    return element;
  };
  for (const [label, run] of TABLE_ACTIONS) button(label, () => run(editor));
  const align = button('', () => cycleAlign(editor));
  const show = () => {
    align.textContent = `align ${column(editor)?.align ?? 'none'}`;
  };
  editor.on('transaction', show);
  show();
  return bar;
}

/* The header cell of the column that holds the selection, and its alignment.
   The schema copies the header's alignment down the column. */
function column(editor: Editor): { head: number; align: Align } | undefined {
  const { state } = editor;
  if (!isInTable(state)) return;
  const $cell = selectionCell(state);
  const start = $cell.start(-1);
  const map = TableMap.get($cell.node(-1));
  const index = map.colCount($cell.pos - start);
  return {
    head: start + (map.map[index] ?? 0),
    align: $cell.nodeAfter?.attrs.align ?? null,
  };
}

function cycleAlign(editor: Editor): void {
  const found = column(editor);
  if (!found) return;
  const next = ALIGNS[(ALIGNS.indexOf(found.align) + 1) % ALIGNS.length];
  editor
    .chain()
    .focus()
    .command(({ tr }) => {
      tr.setNodeAttribute(found.head, 'align', next);
      return true;
    })
    .run();
}

interface Active {
  mark: Mark;
  from: number;
  to: number;
}

/* The link or component mark around the selection, with its range. */
function activeMark(editor: Editor): Active | undefined {
  const { state } = editor;
  for (const name of ['link', 'jsx']) {
    const type = state.schema.marks[name] as MarkType;
    const range = getMarkRange(state.selection.$from, type);
    if (!range) continue;
    const mark = state.doc
      .nodeAt(range.from)
      ?.marks.find((each) => each.type === type);
    if (mark && fieldsOf(mark).length) return { mark, ...range };
  }
}

interface MarkField {
  label: string;
  value: string;
  set: (mark: Mark, value: string) => Record<string, unknown> | undefined;
}

const INLINE_LINK = /^\]\(\s*(<[^>]*>|[^\s)]*)([\s\S]*)\)$/;
const ATTRIBUTE = /([\w:.-]+)=("([^"]*)"|'([^']*)')/g;

/* A link's URL, or the quoted attributes of a component's opening tag. */
function fieldsOf(mark: Mark): MarkField[] {
  if (mark.type.name === 'link')
    return [
      {
        label: 'url',
        value: mark.attrs.href ?? '',
        set(current, href) {
          /* A title after the URL survives; a reference link becomes an
             inline one. */
          const found = INLINE_LINK.exec(current.attrs.close ?? '');
          const url = /[\s()<>]/.test(href) ? `<${href}>` : href;
          return { href, close: found ? `](${url}${found[2]})` : null };
        },
      },
    ];
  const open = String(mark.attrs.open ?? '');
  return [...open.matchAll(ATTRIBUTE)].map((match, n) => ({
    label: match[1] ?? '',
    value: match[3] ?? match[4] ?? '',
    set(current, value) {
      const tag = String(current.attrs.open);
      const now = [...tag.matchAll(ATTRIBUTE)][n];
      if (now?.index == null) return;
      const quote = value.includes('"') ? "'" : '"';
      if (value.includes(quote)) return;
      const written = `${now[1]}=${quote}${value}${quote}`;
      return {
        open:
          tag.slice(0, now.index) +
          written +
          tag.slice(now.index + now[0].length),
      };
    },
  }));
}

/* A bar of inputs under the mark around the cursor. It is rebuilt only when
   the cursor moves to another mark, so typing in an input keeps its focus. */
function markFields(editor: Editor): HTMLElement {
  const bar = Object.assign(document.createElement('div'), {
    className: 'post-editor-controls post-editor-float',
    hidden: true,
  });
  let key = '';
  const update = () => {
    const active = activeMark(editor);
    if (active) pin(bar, editor, active.from, active.to, 'below');
    const next = active ? `${active.mark.type.name}@${active.from}` : '';
    if (next === key) return;
    key = next;
    bar.replaceChildren();
    bar.hidden = !active;
    if (!active) return;
    requestAnimationFrame(() =>
      pin(bar, editor, active.from, active.to, 'below'),
    );
    for (const field of fieldsOf(active.mark)) {
      const input = Object.assign(document.createElement('input'), {
        value: field.value,
        placeholder: field.label,
        className: field.label === 'url' ? 'wide' : '',
      });
      input.addEventListener('input', () =>
        setMark(editor, active.from, (mark) => field.set(mark, input.value)),
      );
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        editor.commands.focus();
      });
      bar.append(
        Object.assign(document.createElement('label'), {
          textContent: field.label,
        }),
        input,
      );
    }
  };
  editor.on('selectionUpdate', update);
  editor.on('transaction', update);
  return bar;
}

/* Swaps the mark that starts at `from` for one with new attributes. */
function setMark(
  editor: Editor,
  from: number,
  change: (mark: Mark) => Record<string, unknown> | undefined,
): void {
  editor.commands.command(({ tr, state }) => {
    const node = state.doc.nodeAt(from);
    for (const mark of node?.marks ?? []) {
      const attrs = ['link', 'jsx'].includes(mark.type.name) && change(mark);
      if (!attrs) continue;
      const range = getMarkRange(state.doc.resolve(from), mark.type);
      if (!range) return false;
      tr.removeMark(range.from, range.to, mark).addMark(
        range.from,
        range.to,
        mark.type.create({ ...mark.attrs, ...attrs }),
      );
      return true;
    }
    return false;
  });
}

/* The site's highlighter, a <Mark> with text. A save adds its import. */
const HIGHLIGHT = { name: 'Mark', open: '<Mark>', close: '</Mark>' };

const FORMATS: { mark: string; label: string; title: string }[] = [
  { mark: 'bold', label: 'B', title: `Bold, ${MOD}+B` },
  { mark: 'italic', label: 'I', title: `Italic, ${MOD}+I` },
  { mark: 'strike', label: 'S', title: 'Strikethrough' },
  { mark: 'code', label: 'Code', title: `Code, ${MOD}+E` },
  { mark: 'link', label: 'Link', title: `Link, ${MOD}+K` },
  { mark: 'jsx', label: 'Highlight', title: '<Mark>' },
];

/* A bar above a selected run of text that adds or removes a mark. It is
   positioned inside the host, so it moves with the block. */
function bubble(editor: Editor, marks: HTMLElement): HTMLElement {
  const bar = Object.assign(document.createElement('div'), {
    className: 'post-editor-controls post-editor-float post-editor-bubble',
    hidden: true,
  });
  bar.addEventListener('mousedown', (event) => event.preventDefault());
  const buttons = FORMATS.map(({ mark, label, title }) => {
    const button = Object.assign(document.createElement('button'), {
      type: 'button',
      textContent: label,
      title,
    });
    button.dataset.mark = mark;
    button.addEventListener('click', () => toggle(editor, mark, marks));
    bar.append(button);
    return button;
  });
  const place = () => {
    const { selection } = editor.state;
    bar.hidden =
      !editor.isFocused ||
      selection.empty ||
      !(selection instanceof TextSelection) ||
      editor.isActive('codeBlock');
    if (bar.hidden) return;
    for (const button of buttons)
      button.ariaPressed = `${isOn(editor, button.dataset.mark ?? '')}`;
    pin(bar, editor, selection.from, selection.to, 'above');
  };
  editor.on('selectionUpdate', place);
  editor.on('transaction', place);
  editor.on('focus', place);
  editor.on('blur', place);
  return bar;
}

function isOn(editor: Editor, mark: string): boolean {
  return mark === 'jsx'
    ? editor.isActive('jsx', { name: HIGHLIGHT.name })
    : editor.isActive(mark);
}

function toggle(editor: Editor, mark: string, marks: HTMLElement): void {
  const on = isOn(editor, mark);
  if (mark === 'link') {
    if (on)
      editor.chain().focus().extendMarkRange('link').unsetMark('link').run();
    else addLink(editor, marks);
  } else if (mark !== 'jsx') editor.chain().focus().toggleMark(mark).run();
  else if (!on) editor.chain().focus().setMark('jsx', HIGHLIGHT).run();
  else
    editor
      .chain()
      .focus()
      .command(({ tr, state }) => {
        const { from, to } = state.selection;
        /* Only highlights: another component around the text stays. */
        state.doc.nodesBetween(from, to, (node) => {
          for (const each of node.marks)
            if (each.type.name === 'jsx' && each.attrs.name === HIGHLIGHT.name)
              tr.removeMark(from, to, each);
        });
        return true;
      })
      .run();
}

/* Mod-K links the selected text, or moves to the URL of the link the cursor
   is in. */
function addLink(editor: Editor, bar: HTMLElement): void {
  if (!activeMark(editor)) {
    if (editor.state.selection.empty) return;
    editor.commands.setMark('link', { href: '', close: null });
  }
  bar.querySelector('input')?.focus();
}

async function save(
  edit: Target & {
    raw: string;
    doc?: JSONContent;
    values?: string[];
    upload?: Upload;
    annotate?: string;
  },
): Promise<void> {
  if (state.kind !== 'open') return;
  const opened = state;
  state = { ...opened, kind: 'saving' };
  const result = await fetch('/__editor/block', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(edit),
  })
    .then(async (response) => ({
      ok: response.ok,
      ...((await response.json()) as { changed?: boolean; error?: string }),
    }))
    .catch((error: unknown) => ({ ok: false, error: String(error) }));
  if (state.kind !== 'saving' || state.session !== opened.session) return;
  if (!result.ok) {
    state = opened;
    return say(`Not saved: ${result.error}.`);
  }
  /* A write reloads the page; until then the block stays as it is. */
  if (!('changed' in result) || !result.changed) close();
  else say('Saved.');
}

/* Closes the open block and drops a load in flight, whose token is then no
   longer current. */
function close(): void {
  if (state.kind === 'open' || state.kind === 'saving') {
    state.session.editor?.destroy();
    state.session.restore();
  }
  state = { kind: 'idle' };
  highlight(undefined);
}

function say(message: string): void {
  toast ??= Object.assign(document.createElement('div'), {
    className: 'post-editor-toast',
  });
  toast.textContent = message;
  document.body.append(toast);
  setTimeout(() => toast?.remove(), 3000);
}
