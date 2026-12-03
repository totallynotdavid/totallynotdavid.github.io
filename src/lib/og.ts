import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { SITE_CONFIG, SITE_URL, type SupportedLanguage } from '@/config/site';

export const OG_SIZE = { width: 1200, height: 630 };

export function ogImagePath(lang: SupportedLanguage, slug?: string): string {
  return slug ? `/og/${lang}/${slug}.png` : `/og/${lang}.png`;
}

export type OgCard =
  | { kind: 'post'; title: string; description?: string; date: string }
  | {
      kind: 'home';
      description: string;
      posts: { title: string; date: string }[];
    };

const ink = '#121212';
const muted = '#6b6b6b';
const line = '#e6e6e6';
const paper = '#fdfdfb';

type Node = { type: string; props: { style?: object; children?: unknown } };

const el = (type: string, style: object, children?: unknown): Node => ({
  type,
  props: { style: { display: 'flex', ...style }, children },
});

function titleSize(title: string): number {
  const words = title.split(/\s+/).length;
  if (words <= 5) return 72;
  if (words <= 9) return 60;
  return 50;
}

function postBody(card: Extract<OgCard, { kind: 'post' }>): Node {
  return el('div', { flexDirection: 'column', maxWidth: 960 }, [
    el(
      'div',
      { fontSize: titleSize(card.title), lineHeight: 1.08, letterSpacing: -2 },
      card.title,
    ),
    card.description &&
      el(
        'div',
        { marginTop: 28, fontSize: 30, lineHeight: 1.4, color: muted },
        card.description,
      ),
  ]);
}

function homeBody(card: Extract<OgCard, { kind: 'home' }>): Node {
  return el('div', { flexDirection: 'column' }, [
    el(
      'div',
      { fontSize: 30, color: muted, marginBottom: 36 },
      card.description,
    ),
    ...card.posts.map((post) =>
      el(
        'div',
        {
          justifyContent: 'space-between',
          padding: '18px 0',
          borderTop: `1px solid ${line}`,
          fontSize: 30,
        },
        [el('div', {}, post.title), el('div', { color: muted }, post.date)],
      ),
    ),
  ]);
}

function layout(card: OgCard, footer: string): Node {
  return el(
    'div',
    {
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: 80,
      background: paper,
      color: ink,
      fontFamily: 'Inter',
      fontWeight: 500,
    },
    [
      el(
        'div',
        { fontSize: card.kind === 'home' ? 72 : 30, letterSpacing: -1 },
        SITE_CONFIG.title,
      ),
      card.kind === 'home' ? homeBody(card) : postBody(card),
      el(
        'div',
        { justifyContent: 'space-between', fontSize: 26, color: muted },
        [el('div', {}, new URL(SITE_URL).host), el('div', {}, footer)],
      ),
    ],
  );
}

const require = createRequire(import.meta.url);

let fonts:
  | Promise<{ name: string; weight: 400 | 500; data: Buffer }[]>
  | undefined;

// Satori reads WOFF but not WOFF2, and @fontsource ships both.
function loadFonts() {
  fonts ??= Promise.all(
    ([400, 500] as const).map(async (weight) => ({
      name: 'Inter',
      weight,
      data: await readFile(
        require.resolve(
          `@fontsource/inter/files/inter-latin-${weight}-normal.woff`,
        ),
      ),
    })),
  );
  return fonts;
}

export async function renderOg(card: OgCard): Promise<Buffer> {
  const footer = card.kind === 'post' ? card.date : '';
  const svg = await satori(layout(card, footer) as never, {
    ...OG_SIZE,
    fonts: await loadFonts(),
  });
  return new Resvg(svg, { fitTo: { mode: 'width', value: OG_SIZE.width } })
    .render()
    .asPng();
}
