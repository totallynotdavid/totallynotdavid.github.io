import { satteri } from '@astrojs/markdown-satteri';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, fontProviders } from 'astro/config';
import postEditor from './plugins/editor/integration.ts';
import footnoteFixes from './plugins/footnote-fixes.ts';
import {
  DEFAULT_LANGUAGE,
  SITE_URL,
  SUPPORTED_LANGUAGES,
} from './src/config/site.ts';

export default defineConfig({
  integrations: [
    mdx(),
    postEditor(),
    sitemap({
      filter: (page) => !['/', '/3xx/'].includes(new URL(page).pathname),
      i18n: {
        defaultLocale: DEFAULT_LANGUAGE,
        locales: Object.fromEntries(SUPPORTED_LANGUAGES.map((l) => [l, l])),
      },
    }),
  ],
  site: SITE_URL,
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: 'Inter',
      cssVariable: '--font-inter',
      weights: ['100 900'],
      fallbacks: ['sans-serif'],
    },
    {
      provider: fontProviders.fontsource(),
      name: 'Commit Mono',
      cssVariable: '--font-commit-mono',
      weights: [400],
      fallbacks: ['monospace'],
    },
    {
      provider: fontProviders.fontsource(),
      name: 'Caveat',
      cssVariable: '--font-caveat',
      weights: [400],
      fallbacks: ['cursive'],
    },
  ],
  redirects: { '/': `/${DEFAULT_LANGUAGE}/` },
  experimental: { redirectPage: true },

  i18n: {
    defaultLocale: DEFAULT_LANGUAGE,
    locales: [...SUPPORTED_LANGUAGES],
    routing: {
      prefixDefaultLocale: true,
    },
  },

  markdown: {
    shikiConfig: {
      themes: { light: 'github-light-default', dark: 'github-dark-default' },
      defaultColor: false,
    },
    processor: satteri({
      hastPlugins: [footnoteFixes],
    }),
  },

  build: {
    inlineStylesheets: 'always',
  },

  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'viewport',
  },

  image: {
    domains: [new URL(SITE_URL).hostname],
  },

  vite: {
    plugins: [tailwindcss()],
  },
});
