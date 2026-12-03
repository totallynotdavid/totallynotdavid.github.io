import { type AnyExtension, Extension, Mark, Node } from '@tiptap/core';
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from '@tiptap/extension-table';
import { Plugin } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import StarterKit from '@tiptap/starter-kit';

/* The editor's schema. The server builds the document and writes it back
   (document.ts), so the schema only has to hold the source each mark and atom
   came with. The extra attributes never reach the page's HTML. */

const hidden = (fallback: unknown = null) => ({
  default: fallback,
  rendered: false,
});

const SourceAttributes = Extension.create({
  name: 'sourceAttributes',
  addGlobalAttributes() {
    return [
      { types: ['bold', 'italic', 'strike'], attributes: { delim: hidden() } },
      { types: ['link'], attributes: { close: hidden() } },
      { types: ['hardBreak'], attributes: { source: hidden('\\') } },
      { types: ['codeBlock'], attributes: { open: hidden(), close: hidden() } },
    ];
  },
});

/* A JSX element with children, such as <Mark>. `open` and `close` are its tags
   as written. */
const Jsx = Mark.create({
  name: 'jsx',
  excludes: '',
  addAttributes() {
    return { name: hidden(''), open: hidden(''), close: hidden('') };
  },
  parseHTML() {
    return [{ tag: '[data-jsx]' }];
  },
  renderHTML({ mark }) {
    const { name, open } = mark.attrs as { name: string; open: string };
    /* An HTML element's classes are the page's own, so it keeps its size. */
    const html = /^[a-z]/.test(name) ? /class="([^"]*)"/.exec(open)?.[1] : null;
    if (name !== 'Mark')
      return [
        'span',
        { 'data-jsx': name, title: `<${name}>`, class: html ?? null },
        0,
      ];

    const color = /color="([^"]*)"/.exec(open)?.[1];
    return [
      'mark',
      { 'data-jsx': name, style: color ? `--marker-color: ${color}` : null },
      0,
    ];
  },
});

/* Inline markdown the editor shows but does not edit: footnote references,
   images, expressions, self-closing components and bare URLs. */
const Source = Node.create({
  name: 'source',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return { source: hidden(''), kind: hidden(''), label: hidden('') };
  },
  parseHTML() {
    return [{ tag: '[data-source]' }];
  },
  renderHTML({ node }) {
    const { kind, label, source } = node.attrs as Record<string, string>;
    return [
      kind === 'footnoteReference' ? 'sup' : 'span',
      { 'data-source': kind, title: source },
      label,
    ];
  },
});

/* A markdown table cell holds one line of inline text. */
const cell = { content: 'paragraph' };

/* GFM aligns a column, not a cell, so every cell takes the alignment of the
   header cell above it. A new row would otherwise come in unaligned. */
const alignColumns = new Plugin({
  appendTransaction(transactions, _old, state) {
    if (!transactions.some((tr) => tr.docChanged)) return null;

    const { tr } = state;
    state.doc.descendants((node, pos) => {
      if (node.type.name !== 'table') return true;

      const map = TableMap.get(node);
      for (let index = map.width; index < map.map.length; index++) {
        const at = map.map[index] ?? 0;
        const align = node.nodeAt(map.map[index % map.width] ?? 0)?.attrs.align;
        if (node.nodeAt(at)?.attrs.align !== align)
          tr.setNodeAttribute(pos + 1 + at, 'align', align);
      }

      return false;
    });

    return tr.docChanged ? tr : null;
  },
});

export const extensions: AnyExtension[] = [
  StarterKit.configure({
    blockquote: false,
    bulletList: false,
    codeBlock: { enableTabIndentation: true, tabSize: 2 },
    listItem: false,
    listKeymap: false,
    orderedList: false,
    /* An editor holds one block; a trailing paragraph would be a second. */
    trailingNode: false,
    underline: false,
    link: { openOnClick: false, autolink: false },
  }),
  SourceAttributes,
  Jsx,
  Source,
  Table.extend({
    addProseMirrorPlugins() {
      return [...(this.parent?.() ?? []), alignColumns];
    },
  }).configure({ resizable: false }),
  TableRow,
  TableHeader.extend(cell),
  TableCell.extend(cell),
];
