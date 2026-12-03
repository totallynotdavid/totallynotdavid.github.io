import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/* A new post is a draft with the frontmatter the collection needs and one
   paragraph, so the page has a block to click. */

export type NewPost =
  | { ok: true; path: string; text: string; url: string }
  | { ok: false; reason: string };

/** Lowercase ASCII words joined by hyphens: "Qué aprendí, #2" is
    "que-aprendi-2". */
export function slugOf(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** `posts` is the posts folder, with one folder per language. */
export function newPost(
  posts: string,
  lang: string,
  title: string,
  today: Date,
): NewPost {
  const name = title.trim();
  if (!name) return { ok: false, reason: 'the title is empty' };
  if (!/^[a-z]{2}$/.test(lang) || !existsSync(resolve(posts, lang)))
    return { ok: false, reason: `there are no ${lang} posts` };

  const slug = slugOf(name);
  if (!slug) return { ok: false, reason: 'the title has no letters' };

  const path = resolve(posts, lang, `${slug}.mdx`);
  if (existsSync(path) || existsSync(path.replace(/x$/, '')))
    return { ok: false, reason: `${lang}/${slug} exists already` };

  const text = draft(name, today);
  return { ok: true, path, text, url: `/${lang}/${slug}/` };
}

/* A JSON string is a valid YAML double-quoted scalar. */
function draft(title: string, today: Date): string {
  return `---
title: ${JSON.stringify(title)}
pubDate: ${dateOf(today)}
description: ""
draft: true
---

Write here.
`;
}

/* The local date as YYYY-MM-DD. */
function dateOf(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}
