import { Extension } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/* The page renders straight quotes, `--`, `---` and `...` as smart
   punctuation, which is narrower, so a paragraph shown with the source's
   characters wraps differently. The editor keeps the source characters, sizes
   them to nothing and draws the page's glyph after them (the .post-editor-smart
   rules in toolbar/style.css). */

const RUN = /'|"|-{2,}|\.\.\./g;
const OPENS = /[\s([{—–-]/;

export const SmartPunctuation = Extension.create({
  name: 'smartPunctuation',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        state: {
          init: (_, { doc }) => decorate(doc),
          apply: (tr, set) => (tr.docChanged ? decorate(tr.doc) : set),
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});

function decorate(doc: Node): DecorationSet {
  const found: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (node.type.spec.code) return false;
    if (!node.isTextblock) return true;

    found.push(...textblockDecorations(node, pos));
    return false;
  });

  return DecorationSet.create(doc, found);
}

/* One decoration for each run outside code in the textblock at pos. */
function textblockDecorations(node: Node, pos: number): Decoration[] {
  /* An atom reads as a letter, so a quote after it closes. */
  const text = node.textBetween(0, node.content.size, undefined, 'x');
  const code = codeRanges(node);
  const found: Decoration[] = [];

  for (const match of text.matchAll(RUN)) {
    const at = match.index;
    if (code.some(([from, to]) => at >= from && at < to)) continue;

    const from = pos + 1 + at;
    found.push(
      Decoration.inline(from, from + match[0].length, {
        class: 'post-editor-smart',
        'data-glyph': glyph(match[0], text[at - 1]),
      }),
    );
  }

  return found;
}

/* Offsets in the textblock of text under a code mark. */
function codeRanges(block: Node): [number, number][] {
  const ranges: [number, number][] = [];

  block.forEach((child, offset) => {
    if (child.marks.some((mark) => mark.type.spec.code))
      ranges.push([offset, offset + child.nodeSize]);
  });

  return ranges;
}

function glyph(run: string, before: string | undefined): string {
  const opens = before === undefined || OPENS.test(before);
  if (run === "'") return opens ? '‘' : '’';
  if (run === '"') return opens ? '“' : '”';
  if (run === '...') return '…';

  const en = enDashes(run.length);
  const em = (run.length - 2 * en) / 3;
  return '—'.repeat(em) + '–'.repeat(en);
}

/* CommonMark's smart dashes: all em dashes when the run divides by three,
   all en dashes when it divides by two, else em dashes then one or two en. */
function enDashes(n: number): number {
  if (n % 3 === 0) return 0;
  if (n % 2 === 0) return n / 2;
  return n % 3 === 2 ? 1 : 2;
}
