import { defineToolbarApp } from 'astro/toolbar';
import type { Opened } from '../protocol.ts';
import { openEditor } from './block.ts';
import { openFields } from './fields.ts';
import { forgetNewPost, newPost, newPostRow, openPost } from './new-post.ts';
import {
  begin,
  close,
  hover,
  isCurrent,
  opened,
  type Target,
} from './session.ts';
import { guardEscape, say } from './ui.ts';
import './style.css';

/* While the app is on, a click on a paragraph, heading, list item, code block
   or table of the post opens that block in a TipTap editor in place. A click
   on a component or the post title makes the text fields the page shows
   editable where they show, and puts the others in a panel below it.
   Mod-Enter saves to the .mdx file and Escape closes. The dev server reloads
   the page after a save. */
export default defineToolbarApp({
  init(_canvas, app) {
    guardEscape();

    let removeRow: (() => void) | undefined;
    app.onToggled(({ state: on }) => {
      document.documentElement.classList.toggle('post-editor-on', on);
      if (on) {
        tagTitle();
        document.addEventListener('click', onClick, true);
        document.addEventListener('mouseover', onHover, true);
        removeRow = newPostRow();
        return;
      }

      document.removeEventListener('click', onClick, true);
      document.removeEventListener('mouseover', onHover, true);
      close();
      removeRow?.();
      forgetNewPost();
    });

    /* The dev server reloads the index, then the new post twice, once it has
       seen the file. The reloaded index finishes the move, and each reload of
       the post within the window turns the app on again. */
    const target = newPost();
    if (target === location.pathname) app.toggleState({ state: true });
    else if (target) void openPost(target);
  },
});

/* What the app adds to the page; a click there is not a click on a block. */
const OWN =
  'astro-dev-toolbar, .post-editor-host, .post-editor-pop, .post-editor-inline, .post-editor-note, .post-editor-new, .post-editor-drop';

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

function onHover(event: MouseEvent): void {
  hover(blockAt(event.target));
}

function onClick(event: MouseEvent): void {
  const element = blockAt(event.target);
  if (!element) return;

  event.preventDefault();
  event.stopPropagation();

  const token = begin(element);
  if (token === undefined) return;
  load(element, event.target as HTMLElement, token).catch((error: unknown) => {
    if (isCurrent(token)) close();
    say(`Not opened: ${error}.`);
  });
}

async function load(
  element: HTMLElement,
  clicked: HTMLElement,
  token: number,
): Promise<void> {
  const target = targetOf(element);
  const query = new URLSearchParams({
    file: target.file,
    start: `${target.start}`,
    end: `${target.end}`,
  });
  if (target.frontmatter) query.set('frontmatter', '');

  const response = await fetch(`/__editor/block?${query}`);
  const block = (await response.json()) as Opened;
  if (!isCurrent(token)) return;

  close();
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
  opened(element, session);
}

/* The source range the page tags on each block it renders from a post. */
function targetOf(element: HTMLElement): Target {
  const [start = 0, end = 0] = (element.dataset.src ?? '')
    .split('-')
    .map(Number);
  return {
    file: element.dataset.srcFile ?? '',
    start,
    end,
    frontmatter: 'frontmatter' in element.dataset,
  };
}
