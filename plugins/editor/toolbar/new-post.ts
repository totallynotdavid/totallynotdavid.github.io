import type { Create, Created } from '../protocol.ts';
import { say, swallowEscape } from './ui.ts';

const NEW_POST = 'post-editor-new-post';
const NEW_POST_WINDOW = 10_000;

/* The path of the post just created, until the window ends. */
export function newPost(): string | undefined {
  const [url, at] = (sessionStorage.getItem(NEW_POST) ?? '').split(' ');
  if (url && Date.now() - Number(at) < NEW_POST_WINDOW) return url;
  forgetNewPost();
}

export function forgetNewPost(): void {
  sessionStorage.removeItem(NEW_POST);
}

export async function openPost(url: string): Promise<void> {
  await reachable(url);
  location.href = url;
}

/* The dev server adds the page once it has seen the new file. */
async function reachable(url: string): Promise<void> {
  for (let tries = 0; tries < 20; tries++) {
    if ((await fetch(url, { method: 'HEAD' })).ok) return;
    await new Promise((done) => setTimeout(done, 250));
  }
}

/* On a post index, a row at the top of the list, shaped like the post it
   makes: the title is typed where titles show, beside today's date. Enter
   writes the draft and opens it. The classes are PostList.astro's. Answers
   the function that takes the row away. */
export function newPostRow(): (() => void) | undefined {
  const list = document.querySelector<HTMLElement>('[data-posts]');
  const lang = list?.dataset.posts;
  if (!list || !lang) return;

  const now = new Date();
  const title = titleInput();
  const row = Object.assign(document.createElement('form'), {
    className: 'post-editor-new',
  });
  row.append(title, dateOf(now));

  row.addEventListener('submit', (event) => {
    event.preventDefault();
    void create({ lang, title: title.value });
  });

  const added = placeRow(list, row, `${now.getFullYear()}`);
  return () => {
    for (const each of added) each.remove();
  };
}

/* Escape clears the title and leaves the row. */
function titleInput(): HTMLInputElement {
  const title = Object.assign(document.createElement('input'), {
    className: 'post-editor-inline',
    placeholder: 'New post',
    title: 'Type a title and press Enter',
  });

  title.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;

    swallowEscape();
    title.value = '';
    title.blur();
  });

  return title;
}

/* The day and month as the list writes them. */
function dateOf(now: Date): HTMLElement {
  const two = (value: number) =>
    Object.assign(document.createElement('span'), {
      textContent: `${value}`.padStart(2, '0'),
    });
  const slash = Object.assign(document.createElement('span'), {
    className: 'opacity-50',
    textContent: '/',
  });

  const date = Object.assign(document.createElement('time'), {
    className:
      'text-text-secondary flex shrink-0 items-center gap-0.5 tracking-tighter tabular-nums opacity-80',
  });
  date.append(two(now.getDate()), slash, two(now.getMonth() + 1));
  return date;
}

/* Puts the row first in this year's group, or in a new group at the top when
   the year has no post yet. Answers what it added to the page. */
function placeRow(
  list: HTMLElement,
  row: HTMLElement,
  year: string,
): Element[] {
  const group = list.querySelector(`[data-year="${year}"]`);
  if (group?.lastElementChild) {
    group.lastElementChild.prepend(row);
    return [row];
  }

  const fresh = yearGroup(year, row);
  const rule = Object.assign(document.createElement('hr'), {
    className: 'border-border border-t',
  });
  list.prepend(fresh, ...(list.children.length ? [rule] : []));
  return [fresh, rule];
}

/* A year's label beside a column that holds the row. */
function yearGroup(year: string, row: HTMLElement): HTMLElement {
  const label = Object.assign(document.createElement('div'), {
    className: 'text-text-secondary w-16 shrink-0 font-medium',
    textContent: year,
  });
  const column = Object.assign(document.createElement('div'), {
    className: 'flex flex-1 flex-col gap-2',
  });
  column.append(row);

  const group = Object.assign(document.createElement('div'), {
    className: 'flex gap-8',
  });
  group.append(label, column);
  return group;
}

async function create(post: Create): Promise<void> {
  const response = await fetch('/__editor/post', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(post),
  });
  const result = (await response.json()) as Created;

  if ('error' in result) return say(`Not created: ${result.error}.`);

  say('Created. Opening it…');
  sessionStorage.setItem(NEW_POST, `${result.url} ${Date.now()}`);
  await openPost(result.url);
}
