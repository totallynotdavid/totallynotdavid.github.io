import type { APIRoute, GetStaticPaths } from 'astro';
import { SUPPORTED_LANGUAGES } from '@/config/site';
import { formatDate, useTranslations } from '@/i18n/utils';
import { type OgCard, renderOg } from '@/lib/og';
import { getPosts, getPostsByYear, parsePostId } from '@/lib/posts';

export const getStaticPaths = (async () => {
  const homes = await Promise.all(
    SUPPORTED_LANGUAGES.map(async (lang) => {
      const posts = (await getPostsByYear(lang)).flatMap((y) => y.posts);
      const card: OgCard = {
        kind: 'home',
        description: useTranslations(lang)('site.description'),
        posts: posts.slice(0, 3).map((post) => ({
          title: post.data.title,
          date: formatDate(post.data.pubDate, lang),
        })),
      };
      return { params: { path: lang }, props: { card } };
    }),
  );

  const posts = (await getPosts()).map((post) => {
    const { lang } = parsePostId(post.id);
    const card: OgCard = {
      kind: 'post',
      title: post.data.title,
      description: post.data.description,
      date: formatDate(post.data.pubDate, lang),
    };
    return { params: { path: post.id }, props: { card } };
  });

  return [...homes, ...posts];
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ card: OgCard }> = async ({ props }) =>
  new Response(new Uint8Array(await renderOg(props.card)), {
    headers: { 'Content-Type': 'image/png' },
  });
