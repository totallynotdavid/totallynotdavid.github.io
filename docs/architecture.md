# Architecture

Astro builds every page ahead of time from MDX files, so the site is static
HTML. This page follows one post, `src/content/posts/en/caefisica.mdx`, until it
becomes `/en/caefisica`. Then it lists what each directory holds.

## From an MDX file to a page

1. During the build, the `satteri` processor configured in
   [`astro.config.ts`](../astro.config.ts) compiles each post's MDX and runs
   [`footnote-fixes`](../plugins/footnote-fixes.ts) over the resulting HTML
   tree.
2. `getStaticPaths` in
   [`[slug].astro`](../src/pages/%5Blang%5D/%5Bslug%5D.astro) calls `getPosts`,
   which reads the `posts` collection that the glob loader in
   [`content.config.ts`](../src/content.config.ts) backs. It splits each entry
   id, here `en/caefisica`, into `lang` and `slug`, and generates one static
   route per post.
3. For each route, the page calls `render(post)` to get the compiled `Content`
   component and its `headings`, and passes them with the post to `PostLayout`.
4. `PostLayout` renders `PostHeader` and `TableOfContents` from the headings,
   wraps the page in `Layout`, and renders
   `<Content components={mdxComponents} />`. `mdxComponents`
   ([`mdx.ts`](../src/components/mdx.ts)) maps the `a`, `h1`, `hr` and `pre`
   Markdown elements to their `ui` components. `Annotation`, `Callout`, `Mark`
   and `MediaEmbed` appear only where a post imports them.
5. `Layout` reads the language from `Astro.currentLocale`, which Astro derives
   from the `i18n` settings in `astro.config.ts`, and uses it for the translated
   UI strings, the hreflang links and the structured data.

## `src/pages`

Astro's file-based router.

- `/` has no page. [`src/config/redirects.ts`](../src/config/redirects.ts) sends
  it to `/en/`, and sends the old `/urls/` addresses to `/galaxia/`.
  [`src/pages/3xx.astro`](../src/pages/3xx.astro) renders the redirect page: a
  meta refresh, a `noindex` tag, a canonical link and an empty body, so no
  unstyled text shows before the browser leaves. It needs Astro's experimental
  `redirectPage` flag. Astro also builds it alone as `/3xx.html`, with no
  target.
- [`src/pages/[lang]/index.astro`](../src/pages/%5Blang%5D/index.astro) renders
  the home page for each supported language: the `src/content/home/<lang>.mdx`
  entry of the `home` collection, followed by the post list. The build fails
  when a supported language has no home entry.
- [`src/pages/[lang]/[slug].astro`](../src/pages/%5Blang%5D/%5Bslug%5D.astro)
  renders one page per post that [`getPosts`](../src/lib/posts.ts) returns.
- [`src/pages/og/[...path].png.ts`](../src/pages/og/%5B...path%5D.png.ts) writes
  the social card for each page: `/og/<lang>.png` for a home page and
  `/og/<lang>/<slug>.png` for a post.

## `src/layouts`

- [`Layout.astro`](../src/layouts/Layout.astro) is the HTML shell: global
  styles, the head from `BaseHead`, the language picker, and the centred
  `<main>` column that every page fills. An `aside` slot sits outside it.
- [`PostLayout.astro`](../src/layouts/PostLayout.astro) wraps `Layout` for post
  pages. It adds the post header and puts the table of contents in the `aside`
  slot. Below the `lg` breakpoint the table of contents hides, and an Index link
  above the article leads back to the home page. Both layouts take the post. Its
  title, description, dates and slug fill the head, and the slug tells the
  language picker and the hreflang links which languages have that post. A page
  without a post is the home page.

## `src/components`

- [`mdx`](../src/components/mdx) holds the components authors import into post
  MDX: `Annotation`, `Callout`, `Mark` and `MediaEmbed`. See
  [mdx-components.md](mdx-components.md).
- [`seo`](../src/components/seo) owns everything in `<head>`.
  [`BaseHead.astro`](../src/components/seo/BaseHead.astro) writes the meta, Open
  Graph and Twitter tags, which point at the page's generated card, the `<Font>`
  tags (Inter is preloaded), the `ClientRouter`, and includes `HreflangLinks`,
  `StructuredData` (JSON-LD, built from
  [`src/config/site.ts`](../src/config/site.ts)) and, in production builds only,
  `Analytics`.
- [`blog`](../src/components/blog) renders the post header, the year-grouped
  post list on the home page, and the table of contents. The header shows a date
  only for a post.
- [`ui`](../src/components/ui) holds small elements: the language picker, and
  the elements that replace Markdown output through
  [`mdx.ts`](../src/components/mdx.ts) (`a`, `h1`, `hr`, `pre`).
- [`Analytics.astro`](../src/components/Analytics.astro) loads the stock Umami
  script with the website ID from `site.ts`.

### Browser behaviour

A component that needs a script wraps its markup in a custom element and defines
that element in its own `<script>` tag. The browser runs `connectedCallback`
when the element enters the page, including after a `ClientRouter` navigation,
and `disconnectedCallback` when it leaves, so no component listens for router
events. Astro bundles each script once however many instances a page has.
Settings travel from props to the script as `data-*` attributes.

- `<table-of-contents>` in
  [`TableOfContents.astro`](../src/components/blog/TableOfContents.astro) marks
  the section in view and flashes a heading the reader jumps to.
- `<annotated-text>` in
  [`Annotation.astro`](../src/components/mdx/Annotation.astro) draws a
  rough-notation bracket once the text scrolls into view, and moves the note
  under the text on a viewport 1080px wide or narrower.
- `<code-block>` in [`Pre.astro`](../src/components/ui/Pre.astro) copies the
  code to the clipboard.

## `src/i18n`

- [`config.ts`](../src/i18n/config.ts) maps each supported language to its
  locale and holds the UI translation strings.
- [`utils.ts`](../src/i18n/utils.ts) exposes `useTranslations`, which looks up a
  UI string for a language and uses the default language for an unknown one, and
  `getLocale` and `getOgLocale`.

## `src/lib`

- [`posts.ts`](../src/lib/posts.ts) loads the `posts` collection, newest first,
  for one language or all. Production builds leave out posts with `draft: true`.
  Each post carries the `lang` and `slug` split from its id. `getPostUrl` builds
  a post URL and `getPostsByYear` groups a language's posts by year.
  `getAlternates` lists the languages a page exists in: every language for the
  home page, and only the languages that have a file for a given slug. The
  language picker and the hreflang links both use it.
- [`og.ts`](../src/lib/og.ts) renders a 1200×630 social card: Satori lays out
  the text in Inter and resvg turns it into a PNG. A post card shows the title,
  description and date; a home card shows the description and the three latest
  posts. The card repeats the light theme colours from `global.css`, because
  Satori reads only inline styles. `ogImagePath` gives the card URL for a page.

## `src/config/site.ts`

[`site.ts`](../src/config/site.ts) holds the site-wide constants used by the
layouts and the SEO components: title, per-language description, site URL,
supported languages, author details and the analytics website ID. The i18n
strings read the title and description from it. `astro.config.ts` imports this
file before the `@/` alias exists, so its imports stay relative or absent.

## `src/content.config.ts`

[`content.config.ts`](../src/content.config.ts) defines the `posts` collection:
a glob loader over `src/content/posts` and the Zod schema that every post's
frontmatter must satisfy. See [writing-posts.md](writing-posts.md).

## `src/styles`

There is no Tailwind config file. [`global.css`](../src/styles/global.css)
imports Tailwind, and its `@theme` block holds the design tokens: colours (with
the dark-mode override), fonts, text sizes and the column width. Body text is
`text-sm` (14px on a 20px line, weight 460), and headings share that size.
Components use the token classes, such as `text-text-secondary` and
`bg-surface`, never a raw value.

[`prose.css`](../src/styles/prose.css) styles `.prose`, the article on posts and
the home page, and the GFM footnotes section. It lives in Tailwind's components
layer, so a utility class wins over it. Its block rules match direct children of
the article only, so an embedded component such as `Callout` or `MediaEmbed`
keeps its own spacing. A component's own styles, such as the table of contents
and its heading highlight, live in the component.

## `public`

Static files served as-is from the site root: the icon, and `robots.txt`, which
points crawlers at the sitemap.

## `plugins/footnote-fixes.ts`

[`footnote-fixes.ts`](../plugins/footnote-fixes.ts) is a hast plugin that runs
during Markdown processing. It removes the class that remark-rehype adds to
footnote backreference links, and turns the `<h2 id="footnote-label">` into an
`<h3>` so it does not compete with the post's own heading levels.

## `plugins/editor`

The dev-only post editor ([editor.md](editor.md)). The
[`postEditor`](../plugins/editor/integration.ts) integration does nothing in a
build. On the dev server it connects the following pieces:

1. [`source-ranges.ts`](../plugins/editor/source-ranges.ts) is a hast plugin
   added to the `satteri` processor. It tags each paragraph, heading, `li`,
   `pre` and `table` of a post with `data-src-file` and `data-src`, the block's
   character range in the `.mdx` file. It gives a component the same attributes
   as props, which `MediaEmbed`, `Annotation` and `Callout` pass to their root
   element. The highlighter replaces each `pre` with one that has no position,
   so a `pre` finds its fence by its text.
2. [`toolbar/`](../plugins/editor/toolbar/index.ts) is the "Edit post" dev
   toolbar app. [`protocol.ts`](../plugins/editor/protocol.ts) holds the shapes
   it and the endpoints exchange. A click on a tagged block fetches its document
   and opens a TipTap editor in its place, with the schema in
   [`schema.ts`](../plugins/editor/schema.ts).
   [`smart.ts`](../plugins/editor/smart.ts) draws straight quotes, dashes and
   `...` as the page's smart punctuation and keeps the source characters, so the
   open block wraps as the page does. A save posts `editor.getJSON()`, and the
   note of a new annotation when the paragraph has one. A click on the title or
   a component opens its fields instead: a field the page shows as text becomes
   editable where it shows, an image takes a dropped or picked file in place,
   and the rest go in a panel beside the element, over its image, or below it. A
   save posts their values. One block is open at a time, and a click on another
   is refused while the open one holds a change. On a page with a post list,
   which [`PostList.astro`](../src/components/blog/PostList.astro) marks with
   `data-posts`, the app adds a "New post" row at the top of the list.
3. `/__editor/block` in [`integration.ts`](../plugins/editor/integration.ts)
   answers `GET` with the block's document or fields and `POST` with a write. It
   accepts only files under `src/content/posts`, and both endpoints accept only
   loopback requests. A `POST` whose range no longer holds the text the page
   loaded gets a 409. [`fields.ts`](../plugins/editor/fields.ts) reads a
   component's quoted attributes, or the frontmatter's text values, with their
   ranges, writes new values there and refuses a result that does not read back.
   [`images.ts`](../plugins/editor/images.ts) places a replacement image next to
   the one it replaces. [`annotate.ts`](../plugins/editor/annotate.ts) wraps a
   paragraph in an `<Annotation>` and refuses a result whose comment does not
   read back. [`imports.ts`](../plugins/editor/imports.ts) adds the import of a
   component a save brings in, such as `<Annotation>` or `<Mark>`, when the post
   lacks one. `/__editor/post` takes a language and a title, and
   [`posts.ts`](../plugins/editor/posts.ts) builds the draft file it writes.
4. [`document.ts`](../plugins/editor/document.ts) owns the markdown. It parses
   the whole file, finds the block at the range, and builds a ProseMirror
   document whose marks and atoms keep their source: delimiters, link closers,
   component tags, footnote references, expressions. It writes a document back
   with the block's container prefix (`> `, list indentation), list marker and
   inferred wrap width. Before a write, it parses the new markdown with stubs of
   the file's definitions and refuses it unless it reads as the same text and
   marks.

[`roundtrip.test.ts`](../plugins/editor/roundtrip.test.ts), run by `bun test`,
opens every block of every post through the same schema. It fails when a block
would change text on a save without edits, or can not take an appended word. It
also drops each component import of a post, adds it back as a save does, and
fails when the post no longer compiles.

## `astro.config.ts`

[`astro.config.ts`](../astro.config.ts) wires the pieces together: the MDX and
Tailwind integrations, the post editor, the sitemap (every page except the
redirect pages, with hreflang alternates), i18n routing (`en` and `es`, with
`en` also prefixed), the `satteri` Markdown processor with `footnote-fixes`
registered as a hast plugin, the `/` redirect, the fonts (variable Inter, Commit
Mono and Caveat from Fontsource), always-inlined stylesheets, and viewport
prefetching.
