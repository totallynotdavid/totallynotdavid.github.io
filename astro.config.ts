import { satteri } from '@astrojs/markdown-satteri';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import footnoteFixes from './plugins/footnote-fixes.ts';
import {
  DEFAULT_LANGUAGE,
  SITE_URL,
  SUPPORTED_LANGUAGES,
} from './src/config/site.ts';

export default defineConfig({
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => new URL(page).pathname !== '/',
      i18n: {
        defaultLocale: DEFAULT_LANGUAGE,
        locales: Object.fromEntries(SUPPORTED_LANGUAGES.map((l) => [l, l])),
      },
    }),
  ],
  site: SITE_URL,
  redirects: { '/': `/${DEFAULT_LANGUAGE}/` },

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
