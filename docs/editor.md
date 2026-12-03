# Editing a post in the browser

```sh
bun run dev
```

Open a post, then click the pencil icon, "Edit post", in the Astro dev toolbar
at the bottom of the page. The title and each paragraph, heading, list item,
footnote, table, code block and component of the post take a tint over their
text when you hover them. Click one to edit it in place.

One block is open at a time. A click on another block opens it when the open
block has no change, and is refused with a message when it has one: save it with
`Ctrl+Enter` or drop it with `Escape` first.

| Key           | What it does                                                        |
| ------------- | ------------------------------------------------------------------- |
| `Ctrl+Enter`  | Saves the block to its `.mdx` file. The page reloads.               |
| `Escape`      | Closes the editor and leaves the file as it was. The app stays on.  |
| `Ctrl+K`      | Links the selected text, or moves to the URL of the link.           |
| `Enter`       | Starts a new paragraph, or a new item in a list.                    |
| `Shift+Enter` | Inserts a hard line break, written as `\` at the end of the line.   |
| `Ctrl+B`      | Bold, written as `**`.                                              |
| `Ctrl+I`      | Italic, written as `_`, or `*` inside a word.                       |
| `Ctrl+E`      | Inline code.                                                        |
| `Tab`         | Moves to the next table cell, or indents a code line by two spaces. |

On macOS, `Cmd` takes the place of `Ctrl`.

The editor opens blocks inside quotes and components, and footnote definitions.
Bold, italic, strikethrough, code, links and components with text, such as
`<Mark>`, are marks you can edit around. Footnote references, images, `{}`
expressions, self-closing components and bare URLs show as chips that you can
move or delete but not edit.

The open block keeps the page's size and wrapping. Straight quotes, `--`, `---`
and `...` show as the page's smart punctuation, and a save writes the characters
you typed.

A save rewrites only the block's own lines. It keeps the quote marker or list
indentation, the list marker and the width the paragraph is wrapped at, and
writes marks with the delimiters they had. Before it writes, it parses the new
markdown and refuses the save unless it reads back as the text you see.

## Marks and dividers

Select text to show a bar above it:

| Button      | Written as                                      |
| ----------- | ----------------------------------------------- |
| `B`         | `**text**`                                      |
| `I`         | `_text_`                                        |
| `S`         | `~~text~~`                                      |
| `Code`      | `` `text` ``                                    |
| `Link`      | `[text](url)`; the URL field opens below.       |
| `Highlight` | `<Mark>text</Mark>`, with the import if missing |

A button that is lit removes its mark from the selection.

Type `---` at the start of an empty line to insert a divider. The page shows it
as three dots, and a save writes `---`. An empty paragraph is dropped on save.

## Links and component marks

With the cursor in a link, a bar under the link shows its URL. With the cursor
in a component mark that has quoted attributes, such as `<Mark color="...">`,
the bar shows those attributes. A change applies as you type and is written on
save. A reference link whose URL you change becomes an inline link.

## The title and components

A click on the title opens the post's top-level text frontmatter: title, date
and description. A click on a component, such as `<MediaEmbed>`, `<Annotation>`
or `<Callout>`, opens its quoted attributes and those of its self-closing
children. A child that fills a slot, such as an annotation's comment, is
labelled with the slot's name.

A value the page shows as text, such as the title or an annotation's comment, is
edited where it shows, on one line. The other values go in a panel beside the
element when the window has room for it, over the top-right corner of the
element's image when the image is wide enough, and below the element otherwise.
A frontmatter value keeps its quoting style when that style can hold it, and is
otherwise written in double quotes. A component value takes the other quote when
it holds the one it had, and a value with both kinds of quote is refused.

An image attribute, `src={pics}` with `import pics from "@/assets/pics.jpeg"`,
is replaced on the image itself: drop an image file on it, or click it to pick
one. The page shows the new image at once, and `Escape` puts the old one back. A
save copies the picked file into the old image's folder under its own name,
lowercased, and points the import at it. A different file with that name gets a
numbered suffix, and the same bytes reuse the file. When another element uses
the same import, the image gets an import of its own. The old file stays.

## Annotations

An open paragraph of the article, outside any quote, list or component, has an
"Annotate" button beside its first line, or below the paragraph on a narrow
window. The button opens a note where the comment will show: beside the
paragraph, or below it on a narrow window. A save wraps the paragraph in an
`<Annotation>` with the note as its comment, and adds the component's import
when the post has none:

```mdx
<Annotation>
  Text of the paragraph, indented two spaces.
  <Fragment slot="comment" set:text="The note" />
</Annotation>
```

The note is written on one line, with runs of spaces collapsed. An empty note,
or one with both kinds of quote, is refused. "Remove note" closes the note, and
the save then writes the paragraph alone.

## Tables and code blocks

An open table has a bar beside it, or below it on a narrow window:

| Control    | What it does                                             |
| ---------- | -------------------------------------------------------- |
| `+ row`    | Adds a row below the cell with the cursor.               |
| `− row`    | Deletes that row.                                        |
| `+ column` | Adds a column to its right.                              |
| `− column` | Deletes that column.                                     |
| `align`    | Cycles that column through none, left, center and right. |

A table whose lines all had the same width is padded again to its widest cell on
save. Any other table is written compact. The leading and trailing pipes stay as
they were, and a `|` typed in a cell is written as `\|`.

An open code block has a language field beside it, or below it on a narrow
window, written after the opening fence. A title or other text after the
language stays while the language does. When the code holds a run of backticks
as long as the fence, the fence grows.

## New post

On `/en/` or `/es/`, with the app on, the post list starts with a "New post" row
beside today's date. Type a title in it and press `Enter`. The editor writes
`src/content/posts/<lang>/<slug>.mdx` and opens it with the app on:

```mdx
---
title: "Qué aprendí, #2"
pubDate: 2026-12-03
description: ""
draft: true
---

Write here.
```

The slug is the title in lowercase ASCII, with each run of other characters
written as one hyphen: `que-aprendi-2`. The date is today's. A draft shows on
the dev server with a "Draft" badge and stays out of a production build. To
publish it, set `draft: false` in the file; the title's fields hold text values
only.

An empty title, a title with no letters or digits, and a slug that already has a
post in that language are refused with a message, and no file is written.
`Escape` clears the title.

The editor exists only on the dev server, and its endpoints answer only requests
from the same machine. A production build holds none of it.

## What it does not do

A click on one of these shows a message with the reason, and the file stays as
it was:

- a list item that starts with something other than a paragraph
- an inline element the editor does not know

A save is refused for:

- an empty block; delete it in the file
- a new item split from a list item that holds a nested list or a second
  paragraph
- a hard break in a heading

The editor opens one block at a time, so it can not merge two blocks. A form
shows no `{}` attribute other than an imported image, and no frontmatter list or
nested value.

A paragraph wrapped unevenly by hand is wrapped evenly when you save an edit to
it.

If the file changed on disk since the page loaded, the save fails with a
conflict. Reload the page and edit again.
