import { mdxToMdast } from 'satteri';
import { findBlock, type JNode, writeBlock } from './document.ts';
import { componentForm } from './fields.ts';
import { withImport } from './imports.ts';

/* Wraps a paragraph of the article in an <Annotation> whose comment is a
   Fragment slot, in the form the posts write by hand:

   <Annotation>
     Text of the paragraph, indented two spaces.
     <Fragment slot="comment" set:text="The note" />
   </Annotation> */

const INDENT = '  ';

type Result = { ok: true; text: string } | { ok: false; reason: string };

interface MdNode {
  type: string;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

export function annotate(
  file: string,
  start: number,
  end: number,
  doc: JNode,
  note: string,
): Result {
  const comment = note.trim().replace(/\s+/g, ' ');
  if (!comment) return refuse('the note is empty');

  /* A JSX string has no escapes. */
  const quote = comment.includes('"') ? "'" : '"';
  if (comment.includes(quote))
    return refuse('the note can not hold both kinds of quote');

  if (!isArticleParagraph(file, start, end))
    return refuse('only a paragraph of the article takes an annotation');

  const found = findBlock(file, start, end);
  if (!found.ok) return found;
  if (doc.content?.length !== 1 || doc.content[0]?.type !== 'paragraph')
    return refuse('an annotation holds one paragraph');

  const body = writeBlock({ ...found.block, prefix: INDENT }, doc);
  if (!body.ok) return body;

  const element = [
    '<Annotation>',
    `${INDENT}${body.text}`,
    fragment(comment, quote, found.block.width),
    '</Annotation>',
  ].join('\n');
  const added = withImport(
    file.slice(0, start) + element + file.slice(end),
    'Annotation',
    start,
  );
  const at = start + added.length;

  const back = commentOf(added.text, at, at + element.length);
  if (back === undefined) return refuse('the annotation did not read back');
  if (back !== comment) return refuse('the note did not read back the same');

  return { ok: true, text: added.text };
}

/* A top-level paragraph: one inside a component or list is not the
   article's. */
function isArticleParagraph(file: string, start: number, end: number): boolean {
  const root = mdxToMdast(file, { position: true }) as unknown as MdNode;
  const top = root.children?.find(
    (node) =>
      node.position?.start.offset === start &&
      node.position?.end.offset === end,
  );

  return top?.type === 'paragraph';
}

/* The comment of the annotation at from..to, or undefined when the element
   there is not one. */
function commentOf(text: string, from: number, to: number): string | undefined {
  const back = componentForm(text, from, to);
  const slots = back?.ok ? back.form.slots : [];
  if (slots.length !== 1 || slots[0]?.label !== 'comment') return undefined;

  return slots[0].value;
}

/* One line when it fits the paragraph's width, else one attribute a line. */
function fragment(comment: string, quote: string, width: number): string {
  const text = `set:text=${quote}${comment}${quote}`;
  const line = `${INDENT}<Fragment slot="comment" ${text} />`;
  if (!width || line.length <= width) return line;

  const inner = INDENT.repeat(2);
  return [
    `${INDENT}<Fragment`,
    `${inner}slot="comment"`,
    `${inner}${text}`,
    `${INDENT}/>`,
  ].join('\n');
}

function refuse(reason: string): { ok: false; reason: string } {
  return { ok: false, reason };
}
