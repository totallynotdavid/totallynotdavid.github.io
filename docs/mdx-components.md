# MDX components

A post can use the four components in
[`src/components/mdx`](../src/components/mdx). Import each one in the post that
uses it, with the `@/` alias for `src/`.

## Annotation

[`Annotation.astro`](../src/components/mdx/Annotation.astro) puts a side note
next to the wrapped text. A [rough-notation](https://roughnotation.com) bracket
draws itself in the text colour the first time the text scrolls into view. On a
viewport wider than 1080px the note sits to the right of the text; on a narrower
one the bracket and note move below it.

```mdx
import Annotation from "@/components/mdx/Annotation.astro";

<Annotation>
  Main text shown inline.
  <Fragment slot="comment" set:text="Note shown next to the main text" />
</Annotation>
```

The default slot holds the annotated text. The `comment` slot holds the note. It
takes no props. Under reduced motion the bracket appears without drawing.

## MediaEmbed

[`MediaEmbed.astro`](../src/components/mdx/MediaEmbed.astro) renders an image, a
video or an iframe. It needs no script: the browser lazy-loads images and
iframes, and `priority` loads them at once. Its text comes from the `media.*`
strings in `src/i18n/config.ts`. For a local image, import the file and pass it
as `src`:

```mdx
import pics from "@/assets/pics.jpeg";
import MediaEmbed from "@/components/mdx/MediaEmbed.astro";

<MediaEmbed src={pics} alt="Descriptive alt text" aspectRatio="16/9" />
```

For a video or a remote file, pass a path under `public/` or a URL:

```mdx
<MediaEmbed
  src="/videos/example-video.mp4"
  caption="A short demo"
  controls
  loop
/>
```

`type` is inferred when omitted. An imported image is always `'image'`. For a
string `src`, the component reads the file extension, ignoring any query string.
It falls back to `'iframe'` when the extension is neither an image nor a video.

| Prop          | Type                                                                                      | Default                                                              |
| ------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `src`         | `string \| ImageMetadata`                                                                 | required                                                             |
| `type`        | `'video' \| 'image' \| 'iframe'`                                                          | inferred from `src`                                                  |
| `poster`      | `string`                                                                                  | —                                                                    |
| `alt`         | `string`                                                                                  | `''`                                                                 |
| `caption`     | `string`                                                                                  | —                                                                    |
| `aspectRatio` | `'auto' \| 'square' \| '16/9' \| '16/10' \| '4/3' \| '21/9' \| '3/2' \| '1/1' \| 'video'` | `'auto'`                                                             |
| `autoplay`    | `boolean`                                                                                 | `false`. A video autoplays only when `muted` is also `true`.         |
| `muted`       | `boolean`                                                                                 | `true`                                                               |
| `loop`        | `boolean`                                                                                 | `false`                                                              |
| `controls`    | `boolean`                                                                                 | `true`                                                               |
| `rounded`     | `boolean`                                                                                 | `true`                                                               |
| `priority`    | `boolean`                                                                                 | `false`. When `true`, the media loads immediately instead of lazily. |
| `preload`     | `'none' \| 'metadata' \| 'auto'`                                                          | `'metadata'`                                                         |
| `sizes`       | `string`                                                                                  | `'(max-width: 768px) 100vw, 800px'` for imported images              |
| `quality`     | `number`                                                                                  | `80`                                                                 |
| `formats`     | `('webp' \| 'avif' \| 'png' \| 'jpg')[]`                                                  | `['avif', 'webp']`. Used for imported images only.                   |
| `width`       | `number`                                                                                  | —. A string `src` image defaults to `1200`.                          |
| `height`      | `number`                                                                                  | —. A string `src` image defaults to `675`.                           |
| `densities`   | `number[]`                                                                                | `[1, 2]`                                                             |

## Callout

[`Callout.astro`](../src/components/mdx/Callout.astro) renders a bordered link
box around its content and opens the link in a new tab. Use it to point to an
external resource.

```mdx
import Callout from "@/components/mdx/Callout.astro";

<Callout href="https://example.com">
  <p>Explore this related resource.</p>
</Callout>
```

| Prop   | Type     | Default  |
| ------ | -------- | -------- |
| `href` | `string` | required |

## Mark

[`Mark.astro`](../src/components/mdx/Mark.astro) highlights the lower half of
its content in pale yellow, like a highlighter pen. With a `color`, it draws a
translucent marker stroke over the whole word instead. The stroke's angle and
uneven edges come from the marked text, so a build always draws it the same way.
Pass a saturated colour: the stroke is mostly transparent.

```mdx
import Mark from "@/components/mdx/Mark.astro";

A <Mark>highlight</Mark> and a <Mark color="rgb(255, 0, 170)">marker</Mark>.
```

| Prop    | Type     | Default |
| ------- | -------- | ------- |
| `color` | `string` | none    |
