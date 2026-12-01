# totallynotdavid.github.io [![deploy](https://github.com/totallynotdavid/totallynotdavid.github.io/actions/workflows/deploy.yml/badge.svg)](https://github.com/totallynotdavid/totallynotdavid.github.io/actions/workflows/deploy.yml)

This is the code for my personal site and blog,
[totallynotdavid.github.io](https://totallynotdavid.github.io). I write in
English and Spanish, and a post can exist in one language or both. The site is
built with [Astro](https://astro.build/), MDX and
[Tailwind CSS](https://tailwindcss.com/), and GitHub Pages hosts it.

It is my site, not a theme. If you copy it, change my details in
[`src/config/site.ts`](src/config/site.ts) and the text in
[`src/content`](src/content).

## Run it locally

Install [mise](https://mise.jdx.dev/), which installs the Bun and Node versions
this repository uses. Then:

```sh
mise install
bun install
bun run dev
```

Open <http://localhost:4321>. It sends you to `/en/`, and the Spanish site is at
`/es/`.

## What's in it

- Posts in MDX, one file per language. The language switcher and the `hreflang`
  tags link a post to its translation.
- A home page in each language, with my intro and my posts grouped by year.
- A table of contents on each post that marks the section you are reading.
- Footnotes, and light and dark themes that follow your system setting.
- Drafts: a post with `draft: true` shows up on the dev server only.
- MDX components for side notes, highlights, link boxes, and images, videos and
  embeds.
- Canonical URLs, Open Graph and Twitter cards, and JSON-LD.
- [Umami](https://umami.is/) analytics, in production builds only.

## More

The [manual](docs/readme.md) covers writing a post, the MDX components, the
development commands, how the site deploys, and how the code fits together.
