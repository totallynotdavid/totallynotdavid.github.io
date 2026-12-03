import { type CollectionEntry, getCollection } from 'astro:content';
import { getRelativeLocaleUrl } from 'astro:i18n';
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '@/config/site';

export type Post = CollectionEntry<'posts'>;

export async function getPosts(): Promise<Post[]> {
  return getCollection(
    'posts',
    ({ data }) => !import.meta.env.PROD || !data.draft,
  );
}

export function parsePostId(id: string) {
  const [folder, ...slugParts] = id.split('/');
  const lang = SUPPORTED_LANGUAGES.find((supported) => supported === folder);
  if (!lang) throw new Error(`Post ${id} is not in a language folder`);
  return { lang, slug: slugParts.join('/') };
}

export function getPostUrl(post: Post): string {
  const { lang, slug } = parsePostId(post.id);
  return getRelativeLocaleUrl(lang, slug);
}

export async function getPostsByYear(lang: SupportedLanguage) {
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
