import { type CollectionEntry, getCollection } from 'astro:content';
import { getRelativeLocaleUrl } from 'astro:i18n';
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '@/config/site';

// A post's id is `<lang>/<slug>`: the folder under src/content/posts.
export type Post = CollectionEntry<'posts'> & {
  lang: SupportedLanguage;
  slug: string;
};

function withLocation(entry: CollectionEntry<'posts'>): Post {
  const [folder, ...slugParts] = entry.id.split('/');
  const lang = SUPPORTED_LANGUAGES.find((supported) => supported === folder);
  if (!lang) throw new Error(`Post ${entry.id} is not in a language folder`);
  return { ...entry, lang, slug: slugParts.join('/') };
}

// Newest first. Drafts appear only in dev.
export async function getPosts(lang?: SupportedLanguage): Promise<Post[]> {
  const entries = await getCollection(
    'posts',
    ({ data }) => !import.meta.env.PROD || !data.draft,
  );
  return entries
    .map(withLocation)
    .filter((post) => !lang || post.lang === lang)
    .sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

export function getPostUrl(post: Post): string {
  return getRelativeLocaleUrl(post.lang, post.slug);
}

export async function getPostsByYear(lang: SupportedLanguage) {
  const byYear = new Map<number, Post[]>();
  for (const post of await getPosts(lang)) {
    const year = post.data.pubDate.getFullYear();
    byYear.set(year, [...(byYear.get(year) ?? []), post]);
  }
  return [...byYear].map(([year, posts]) => ({ year, posts }));
}

// The languages a page exists in: every language for a home page, the
// languages that hold a post with this slug otherwise.
export async function getAlternates(
  slug?: string,
): Promise<SupportedLanguage[]> {
  if (!slug) return [...SUPPORTED_LANGUAGES];
  const posts = await getPosts();
  return SUPPORTED_LANGUAGES.filter((lang) =>
    posts.some((post) => post.lang === lang && post.slug === slug),
  );
}
