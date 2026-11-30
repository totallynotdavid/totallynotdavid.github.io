import { type CollectionEntry, getCollection } from 'astro:content';
import { getRelativeLocaleUrl } from 'astro:i18n';
import type { SupportedLanguage } from '@/i18n/config';

export type Post = CollectionEntry<'posts'>;

/** Drafts are only built by the dev server. */
export async function getPosts(): Promise<Post[]> {
  return getCollection(
    'posts',
    ({ data }) => !import.meta.env.PROD || !data.draft,
  );
}

/** A post id is `lang/slug`: the folder is the language, the file the slug. */
export function parsePostId(id: string) {
  const [lang, ...slugParts] = id.split('/');
  return { lang: lang as SupportedLanguage, slug: slugParts.join('/') };
}

export function getPostUrl(post: Post): string {
  const { lang, slug } = parsePostId(post.id);
  return getRelativeLocaleUrl(lang, slug);
}

/** The posts written in `lang`, grouped by year, newest first. */
export async function getPostsByYear(lang: string) {
  const byYear = new Map<number, Post[]>();

  for (const post of await getPosts()) {
    if (parsePostId(post.id).lang !== lang) continue;
    const year = post.data.pubDate.getFullYear();
    byYear.set(year, [...(byYear.get(year) ?? []), post]);
  }

  return [...byYear]
    .sort(([a], [b]) => b - a)
    .map(([year, posts]) => ({
      year,
      posts: posts.sort(
        (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf(),
      ),
    }));
}
