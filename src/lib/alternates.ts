import { SUPPORTED_LANGUAGES } from '@/config/site';
import type { SupportedLanguage } from '@/i18n/config';
import { getPosts, parsePostId } from '@/lib/posts';

export async function getAlternates(
  slug?: string,
): Promise<SupportedLanguage[]> {
  if (!slug) return [...SUPPORTED_LANGUAGES];

  const posts = (await getPosts()).map((post) => parsePostId(post.id));
  return SUPPORTED_LANGUAGES.filter((lang) =>
    posts.some((post) => post.lang === lang && post.slug === slug),
  );
}
