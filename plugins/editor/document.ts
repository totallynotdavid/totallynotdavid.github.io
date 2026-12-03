import { mdxToMdast } from 'satteri';

/* The server's side of the editor. It parses the whole post, finds the block a
   click names, and turns its inline markdown into a ProseMirror document whose
   marks and atoms carry their exact source. A save serializes the edited
   document in the post's layout, then parses the result again and refuses to
   write unless it reads back as the document the browser sent. */

export interface JMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface JNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JNode[];
  text?: string;
  marks?: JMark[];
}

interface MdNode {
  type: string;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
  value?: string;
  depth?: number;
  url?: string;
  title?: string | null;
  name?: string | null;
  alt?: string | null;
  identifier?: string;
  label?: string | null;
  spread?: boolean | null;
  lang?: string | null;
  align?: (Align | null)[] | null;
}

type Align = 'left' | 'right' | 'center';

/** How a table was laid out, so a save writes it the same way. */
interface TableLayout {
  /** Every line is padded to the same width. */
  padded: boolean;
  /** Rows start and end with a pipe. */
  edges: boolean;
  /** The delimiter row as written, kept while the alignment is unchanged. */
  delimiter: string;
  align: (Align | null)[];
}

/** Where a block sits in the file and how its lines are laid out. */
export interface Block {
  start: number;
  end: number;
  doc: JNode;
  /** Prepended to every line after the first. */
  prefix: string;
  /** Column to wrap at, or 0 to keep each paragraph on one line. */
  width: number;
  /** The marker of a tight list item: a new paragraph becomes a new item. */
  item?: { indent: string; marker: string };
  /** Why a split into several paragraphs cannot be written. */
  noSplit?: string;
  table?: TableLayout;
  /** A stub of each link and footnote definition in the file. A block read
      alone needs them, or `[^1]` and `[a][b]` parse as plain text. */
  definitions: string;
}

export type Found = { ok: true; block: Block } | { ok: false; reason: string };

/** The text a node's positions point into, and how a slice of it loses the
    container prefix on its later lines. */
interface Origin {
  file: string;
  unprefix: (source: string) => string;
}

/** A block's place on its lines. */
interface Span extends Origin {
  from: number;
  to: number;
  /** The text between the start of the line and the block. */
  lead: string;
  raw: string;
  prefix: string;
}

const PARSE = {
  position: true,
  features: { gfm: true, smartPunctuation: false },
} as const;
const WIDTH = 80;
const OPENED = ['paragraph', 'heading', 'code', 'table'];
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LINE_START_SYNTAX = /^(?:[-*+>]|#+|\d+[.)]|=+)$/;
const GLUE = '\u0000';

export function findBlock(file: string, start: number, end: number): Found {
  const root = parse(file);
  const located = locate(root, start, end);
  if (!located) return locked('the page is older than the file; reload it');

  const path = openPath(located);
  if (typeof path === 'string') return locked(path);

  const target = path.at(-1) as MdNode;
  if (!OPENED.includes(target.type))
    return locked(`the editor does not open a ${target.type}`);

  const span = spanOf(file, target);
  let node: JNode;
  try {
    node = blockNode(target, span);
  } catch (error) {
    return locked((error as Error).message);
  }

  return {
    ok: true,
    block: {
      start: span.from,
      end: span.to,
      doc: { type: 'doc', content: [node] },
      prefix: span.prefix,
      width: isTextual(target) ? layoutWidth(node, span) : WIDTH,
      ...listItem(path, span.lead),
      table:
        target.type === 'table'
          ? tableLayout(span.unprefix(span.raw), target.align ?? [])
          : undefined,
      definitions: definitions(root),
    },
  };
}

/* A list item or footnote opens at its first paragraph. The reason when it
   can not. */
function openPath(path: MdNode[]): MdNode[] | string {
  const last = path.at(-1) as MdNode;
  if (last.type !== 'listItem' && last.type !== 'footnoteDefinition')
    return path;

  const first = last.children?.[0];
  if (first?.type !== 'paragraph')
    return `it starts with a ${first?.type ?? 'blank line'}`;

  return [...path, first];
}

function isTextual(node: MdNode): boolean {
  return node.type === 'paragraph' || node.type === 'heading';
}

function spanOf(file: string, target: MdNode): Span {
  const from = offset(target, 'start');
  const to = offset(target, 'end');
  const lead = file.slice(file.lastIndexOf('\n', from - 1) + 1, from);
  const raw = file.slice(from, to);
  const prefix = linePrefix(lead, raw, isTextual(target));

  return {
    file,
    from,
    to,
    lead,
    raw,
    prefix,
    unprefix: (source) => unprefix(source, prefix),
  };
}

/* A paragraph's later lines may sit lazily under a quote or list; a code
   block's or table's lines all carry the container's prefix. */
function linePrefix(lead: string, raw: string, textual: boolean): string {
  const next = raw.indexOf('\n');
  if (next < 0 || !textual) return lead.replace(/[^>]/g, ' ');

  return /^[ \t>]*/.exec(raw.slice(next + 1))?.[0] ?? '';
}

function unprefix(source: string, prefix: string): string {
  return source
    .split('\n')
    .map((line, i) => {
      if (i === 0) return line;
      return line.startsWith(prefix)
        ? line.slice(prefix.length)
        : line.trimStart();
    })
    .join('\n');
}

/* A paragraph that opens a tight list item writes a new paragraph as a new
   item, unless the item holds a nested block. */
function listItem(
  path: MdNode[],
  lead: string,
): Pick<Block, 'item' | 'noSplit'> {
  const parent = path.at(-2);
  const list = path.at(-3);
  if (parent?.type !== 'listItem' || list?.spread !== false) return {};

  const marker = /^(.*?)((?:[-*+]|\d+[.)]) +)$/.exec(lead);
  return {
    item: marker ? { indent: marker[1], marker: marker[2] } : undefined,
    noSplit:
      (parent.children?.length ?? 0) > 1
        ? 'a list item with a nested block can not be split'
        : undefined,
  };
}

/* An mdast block to the editor's node. */
function blockNode(node: MdNode, origin: Origin): JNode {
  switch (node.type) {
    case 'heading':
      return {
        type: 'heading',
        attrs: { level: node.depth },
        content: inline(node.children ?? [], origin),
      };
    case 'paragraph':
      return {
        type: 'paragraph',
        content: inline(node.children ?? [], origin),
      };
    case 'code':
      return codeNode(node, origin);
    case 'thematicBreak':
      return { type: 'horizontalRule' };
    case 'table':
      return tableNode(node, origin);
    default:
      throw new Error(`the editor does not open a ${node.type}`);
  }
}

function codeNode(node: MdNode, origin: Origin): JNode {
  const lines = sourceOf(node, origin).split('\n');
  const open = lines[0] ?? '';
  const run = FENCE.exec(open)?.[1];
  if (!run) throw new Error('it is an indented code block');

  const last = lines.at(-1) ?? '';
  const closed =
    lines.length > 1 &&
    new RegExp(`^ {0,3}\\${run[0]}{${run.length},}[ \\t]*$`).test(last);

  return {
    type: 'codeBlock',
    attrs: { language: node.lang ?? null, open, close: closed ? last : null },
    content: node.value ? [{ type: 'text', text: node.value }] : [],
  };
}

/* Every row gets as many cells as the header. */
function tableNode(node: MdNode, origin: Origin): JNode {
  const rows = node.children ?? [];
  const columns = rows[0]?.children?.length ?? 0;

  return {
    type: 'table',
    content: rows.map((row, r) => ({
      type: 'tableRow',
      content: Array.from({ length: columns }, (_, c) => {
        const cell = row.children?.[c];
        const content = cell ? inline(cell.children ?? [], origin) : [];
        return {
          type: r === 0 ? 'tableHeader' : 'tableCell',
          attrs: { align: node.align?.[c] ?? null },
          content: [
            content.length
              ? { type: 'paragraph', content }
              : { type: 'paragraph' },
          ],
        };
      }),
    })),
  };
}

function tableLayout(raw: string, align: (Align | null)[]): TableLayout {
  const lines = raw.split('\n');
  const widths = new Set(lines.map(width));

  return {
    padded: widths.size === 1,
    edges: lines[0]?.trimStart().startsWith('|') ?? true,
    delimiter: lines[1] ?? '',
    align,
  };
}

function width(text: string): number {
  return [...text].length;
}

function definitions(root: MdNode): string {
  const stubs: string[] = [];

  const walk = (node: MdNode) => {
    if (node.type === 'definition') stubs.push(`[${node.label}]: #`);
    else if (node.type === 'footnoteDefinition')
      stubs.push(`[^${node.label}]: .`);
    node.children?.forEach(walk);
  };
  walk(root);

  return stubs.join('\n\n');
}

/* A block written on one line that overflows stays on one line. Otherwise
   the posts are wrapped by hand, at 80 columns or wider, so the block keeps
   the first width whose wrap gives back its lines; 80 when none does. */
function layoutWidth(node: JNode, span: Span): number {
  const { lead, raw, prefix } = span;
  if (node.type === 'heading') return 0;
  if (!raw.includes('\n') && lead.length + raw.length > WIDTH) return 0;

  for (let width = WIDTH; width <= 2 * WIDTH; width++) {
    const text = markdown(node, width - prefix.length);
    if (text?.replaceAll('\n', `\n${prefix}`) === raw) return width;
  }

  return WIDTH;
}

/* Inline mdast to ProseMirror nodes. */
function inline(nodes: MdNode[], origin: Origin, marks: JMark[] = []): JNode[] {
  return nodes.flatMap((node) => inlineNode(node, origin, marks));
}

/* Soft line breaks become spaces; the serializer wraps the text again. A
   link or component the editor can not wrap text in becomes an atom. */
function inlineNode(node: MdNode, origin: Origin, marks: JMark[]): JNode[] {
  const { file } = origin;
  const start = offset(node, 'start');
  const empty = !node.children?.length;

  const wrap = (mark: JMark) =>
    inline(node.children ?? [], origin, [...marks, mark]);
  const atom = (label: string, kind = node.type) => [
    withMarks(
      {
        type: 'source',
        attrs: { source: sourceOf(node, origin), kind, label },
      },
      marks,
    ),
  ];

  switch (node.type) {
    case 'text': {
      const text = (node.value ?? '').replace(/\n/g, ' ');
      return [withMarks({ type: 'text', text }, marks)];
    }
    case 'emphasis':
      return wrap({ type: 'italic', attrs: { delim: file[start] } });
    case 'strong':
      return wrap({
        type: 'bold',
        attrs: { delim: file.slice(start, start + 2) },
      });
    case 'delete':
      return wrap({
        type: 'strike',
        attrs: { delim: /^~+/.exec(file.slice(start))?.[0] },
      });
    case 'inlineCode':
      return [
        withMarks({ type: 'text', text: node.value }, [
          ...marks,
          { type: 'code' },
        ]),
      ];
    case 'break': {
      const source = sourceOf(node, origin).replace(/\n$/, '');
      return [{ type: 'hardBreak', attrs: { source } }];
    }
    case 'link':
    case 'linkReference': {
      if (empty || file[start] !== '[')
        return atom(sourceOf(node, origin), 'link');

      const href = node.url ?? `#${node.identifier}`;
      return wrap({
        type: 'link',
        attrs: { href, close: tags(node, origin).close },
      });
    }
    case 'mdxJsxTextElement':
      if (empty || !node.name) return atom(sourceOf(node, origin), 'jsx');
      return wrap({
        type: 'jsx',
        attrs: { name: node.name, ...tags(node, origin) },
      });
    case 'footnoteReference':
      return atom(node.identifier ?? '');
    case 'image':
      return atom(node.alt || 'image');
    case 'mdxTextExpression':
      return atom(sourceOf(node, origin));
    default:
      throw new Error(`it holds a ${node.type} the editor does not handle`);
  }
}

function sourceOf(node: MdNode, origin: Origin): string {
  const { file, unprefix } = origin;
  return unprefix(file.slice(offset(node, 'start'), offset(node, 'end')));
}

/* The text around a node's children: its opening and closing tags. */
function tags(node: MdNode, origin: Origin): { open: string; close: string } {
  const { file, unprefix } = origin;
  const children = node.children ?? [];
  const first = offset(children[0] as MdNode, 'start');
  const last = offset(children.at(-1) as MdNode, 'end');

  return {
    open: unprefix(file.slice(offset(node, 'start'), first)),
    close: unprefix(file.slice(last, offset(node, 'end'))),
  };
}

function withMarks(node: JNode, marks: JMark[]): JNode {
  return marks.length ? { ...node, marks } : node;
}

/** The new text for the block's range, or why it can not be written. */
export function writeBlock(
  block: Block,
  doc: JNode,
): { ok: true; text: string } | { ok: false; reason: string } {
  /* An empty paragraph is a line the writer left, such as the one the editor
     adds after a divider; it writes as nothing. */
  const blocks = (doc.content ?? []).filter(
    (b) => b.type !== 'paragraph' || b.content?.length,
  );
  if (!blocks.length)
    return locked('the block is empty; delete it in the file');
  if (blocks.length > 1 && block.noSplit) return locked(block.noSplit);

  const parts: string[] = [];
  for (const [index, node] of blocks.entries()) {
    const name = `${NAMES[node.type] ?? node.type} ${index + 1}`;
    if (index > 0 && block.item && node.type !== 'paragraph')
      return locked(`${name} can not be written as a list item`);

    const text = readableText(node, block);
    if (text === undefined)
      return locked(`${name} would not read back the same`);

    parts.push(separator(block, index) + indent(text, block.prefix));
  }

  return { ok: true, text: parts.join('') };
}

const NAMES: Record<string, string> = {
  paragraph: 'paragraph',
  heading: 'the heading',
  codeBlock: 'code block',
  table: 'the table',
  horizontalRule: 'divider',
};

/* The node in the first style that reads back as the node. */
function readableText(node: JNode, block: Block): string | undefined {
  for (const style of STYLES) {
    const text = write(node, block, style);
    if (text !== undefined && readsAs(text, node, block.definitions))
      return text;
  }
}

/* What goes before a block of a save: nothing before the first, the next
   marker in a tight list, else a blank line. */
function separator(block: Block, index: number): string {
  if (index === 0) return '';
  if (block.item) {
    const { indent, marker } = block.item;
    return `\n${indent}${nextMarker(marker, index)}`;
  }

  return `\n${block.prefix.trimEnd()}\n${block.prefix}`;
}

function write(node: JNode, block: Block, style: Style): string | undefined {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      return markdown(node, block.width - block.prefix.length, style);
    case 'codeBlock':
      return fenced(node);
    case 'table':
      return table(node, block.table, style);
    case 'horizontalRule':
      return '---';
    default:
      return undefined;
  }
}

/* Lines after the first take the container prefix; a blank line takes it
   without its trailing space. */
function indent(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((line, i) => {
      if (i === 0) return line;
      return line ? prefix + line : prefix.trimEnd();
    })
    .join('\n');
}

/* The opening line is kept as written, info string and all. */
function fenced(node: JNode): string {
  const code = (node.content ?? []).map((n) => n.text ?? '').join('');
  const language = (node.attrs?.language as string | null) ?? '';
  const source = (node.attrs?.open as string | null) ?? '```';
  const run = FENCE.exec(source)?.[1] ?? '```';

  /* The info string's first word is the language; the rest (a title, say)
     stays only while the language does. */
  const info = source.slice(source.indexOf(run) + run.length).trim();
  const open = info.split(/\s/)[0] === language ? source : `${run}${language}`;
  const close = (node.attrs?.close as string | null) || run;

  const fence = fenceFor(code, run);
  const grow = (line: string) => line.replace(/[`~]+/, fence);
  return [grow(open), ...(code ? [code] : []), grow(close)].join('\n');
}

/* The fence grows past the longest run of its character that opens a line of
   the code, so the code can not close it early. */
function fenceFor(code: string, run: string): string {
  const char = run[0] as '`' | '~';
  const opens = char === '`' ? /^ {0,3}(`+)/ : /^ {0,3}(~+)/;
  const inner = code
    .split('\n')
    .map((line) => (opens.exec(line)?.[1]?.length ?? 0) + 1);

  return char.repeat(Math.max(run.length, ...inner));
}

/** A table's columns as a save writes them. */
interface Grid {
  columns: number;
  widths: number[];
  align: (Align | null)[];
  padded: boolean;
  edges: boolean;
}

/* One line per row. The delimiter row stays as written while the table is
   not padded and its alignment is unchanged. */
function table(
  node: JNode,
  layout: TableLayout | undefined,
  style: Style,
): string | undefined {
  const rows = tableRows(node, style);
  if (!rows) return undefined;

  const grid = gridOf(node, rows, layout);
  const keep =
    layout &&
    !grid.padded &&
    JSON.stringify(layout.align) === JSON.stringify(grid.align);
  const delimiter = keep
    ? layout.delimiter
    : tableLine(
        grid,
        Array.from({ length: grid.columns }, (_, c) => dashes(grid, c)),
      );

  const [head = [], ...body] = rows;
  return [
    tableLine(grid, head),
    delimiter,
    ...body.map((cells) => tableLine(grid, cells)),
  ].join('\n');
}

function tableRows(node: JNode, style: Style): string[][] | undefined {
  const rows: string[][] = [];

  for (const row of node.content ?? []) {
    const cells: string[] = [];
    for (const cell of row.content ?? []) {
      const text = cellText(cell, style);
      if (text === undefined) return undefined;
      cells.push(text);
    }
    rows.push(cells);
  }

  return rows;
}

/* A cell can be neither merged nor hold a hard break, and its pipes are
   escaped, code spans included: GFM splits the row before it reads code. */
function cellText(cell: JNode, style: Style): string | undefined {
  const { colspan = 1, rowspan = 1 } = cell.attrs ?? {};
  if (colspan !== 1 || rowspan !== 1) return undefined;

  const content = cell.content?.[0]?.content ?? [];
  const segments = serialize(expelSpaces(content), style);
  if (segments.length > 1) return undefined;

  return escapePipes(unglue(segments[0]?.text ?? ''));
}

function gridOf(
  node: JNode,
  rows: string[][],
  layout: TableLayout | undefined,
): Grid {
  const columns = Math.max(0, ...rows.map((cells) => cells.length));
  const padded = layout?.padded ?? true;
  const widths = Array.from({ length: columns }, (_, c) =>
    padded ? Math.max(3, ...rows.map((cells) => width(cells[c] ?? ''))) : 3,
  );

  return {
    columns,
    widths,
    align: columnAlign(node, columns),
    padded,
    edges: layout?.edges ?? true,
  };
}

function tableLine(grid: Grid, cells: string[]): string {
  const padded = Array.from({ length: grid.columns }, (_, c) =>
    pad(grid, cells[c] ?? '', c),
  );

  return grid.edges
    ? `| ${padded.join(' | ')} |`
    : padded.join(' | ').trimEnd();
}

function pad(grid: Grid, text: string, c: number): string {
  const gap = (grid.widths[c] ?? 0) - width(text);
  if (!grid.padded || gap <= 0) return text;

  if (grid.align[c] === 'right') return ' '.repeat(gap) + text;
  if (grid.align[c] === 'center') {
    const left = Math.floor(gap / 2);
    return ' '.repeat(left) + text + ' '.repeat(gap - left);
  }

  return text + ' '.repeat(gap);
}

function dashes(grid: Grid, c: number): string {
  const n = grid.widths[c] ?? 3;
  if (grid.align[c] === 'left') return `:${'-'.repeat(n - 1)}`;
  if (grid.align[c] === 'right') return `${'-'.repeat(n - 1)}:`;
  if (grid.align[c] === 'center') return `:${'-'.repeat(n - 2)}:`;
  return '-'.repeat(n);
}

/* A column's alignment is the first one set in it. The toolbar sets a whole
   column at once. */
function columnAlign(node: JNode, columns: number): (Align | null)[] {
  return Array.from({ length: columns }, (_, c) => {
    for (const row of node.content ?? []) {
      const align = row.content?.[c]?.attrs?.align as Align | null | undefined;
      if (align) return align;
    }
    return null;
  });
}

function escapePipes(text: string): string {
  return text.replace(/(\\*)\|/g, (match, slashes: string) =>
    slashes.length % 2 ? match : `${slashes}\\|`,
  );
}

function nextMarker(marker: string, index: number): string {
  return marker.replace(/^\d+/, (n) => `${Number(n) + index}`);
}

/* How a save writes what the editor added, in the order a save tries them.
   Tier 1 escapes what would read as markup where it stands; tier 2 escapes
   every markdown character. A new italic is `_`, or `*` where `_` can not
   open, inside a word. Marks the block came with keep their delimiters. */
interface Style {
  tier: 1 | 2;
  italic: '_' | '*';
}

const STYLES: Style[] = [
  { tier: 1, italic: '_' },
  { tier: 1, italic: '*' },
  { tier: 2, italic: '_' },
  { tier: 2, italic: '*' },
];

/** The block's markdown without the container prefix, or undefined when a
    paragraph holds what markdown can not say. */
export function markdown(
  node: JNode,
  width: number,
  style: Style = STYLES[0] as Style,
): string | undefined {
  const segments = serialize(expelSpaces(node.content ?? []), style).map(
    ({ text, brk }) => ({ text: escapeLineStart(text), brk }),
  );

  if (node.type === 'heading') {
    if (segments.length > 1) return undefined;

    const level = Number(node.attrs?.level ?? 2);
    return `${'#'.repeat(level)} ${unglue(segments[0]?.text ?? '')}`;
  }

  return segments.map(({ text, brk }) => wrap(text, width) + brk).join('\n');
}

interface Segment {
  text: string;
  /** The hard break that ends the segment, empty for the last one. */
  brk: string;
}

/* Marks open outermost first: of the marks a node starts, the one that
   continues furthest opens first. A mark that ends closes every mark opened
   inside it, which reopen on the next node. Code is always innermost, so it
   wraps one text node at a time. */
function serialize(nodes: JNode[], style: Style): Segment[] {
  const segments: Segment[] = [];
  const stack: JMark[] = [];
  let out = '';

  for (const [index, node] of nodes.entries()) {
    const marks = (node.marks ?? []).filter((mark) => mark.type !== 'code');
    const closed = stack.splice(sharedDepth(stack, marks)).reverse();
    out += closed.map((mark) => closer(mark, style.italic)).join('');

    const opened = opening(nodes, index, marks, stack);
    out += opened.map((mark) => glue(opener(mark, style.italic))).join('');
    stack.push(...opened);

    if (node.type === 'hardBreak') {
      segments.push({ text: out, brk: String(node.attrs?.source ?? '\\') });
      out = '';
    } else {
      out += leafText(node, stack, style);
    }
  }

  out += stack
    .reverse()
    .map((mark) => closer(mark, style.italic))
    .join('');
  segments.push({ text: out, brk: '' });

  return segments.map(({ text, brk }) => ({ text: text.trim(), brk }));
}

/* How many marks at the bottom of the stack the node keeps. */
function sharedDepth(stack: JMark[], marks: JMark[]): number {
  let keep = 0;
  while (
    keep < stack.length &&
    marks.some((mark) => same(mark, stack[keep] as JMark))
  )
    keep++;
  return keep;
}

/* The node's marks that are not open yet, the one that runs furthest
   first. */
function opening(
  nodes: JNode[],
  index: number,
  marks: JMark[],
  stack: JMark[],
): JMark[] {
  const extent = (mark: JMark) => {
    let n = index;
    while (nodes[n]?.marks?.some((m) => same(m, mark))) n++;
    return n;
  };

  return marks
    .filter((mark) => !stack.some((m) => same(m, mark)))
    .sort((a, b) => extent(b) - extent(a));
}

/* Text inside a link is glued, so a wrap never breaks the link. */
function leafText(node: JNode, stack: JMark[], style: Style): string {
  if (node.type === 'source') return glue(String(node.attrs?.source ?? ''));
  if (node.marks?.some((mark) => mark.type === 'code'))
    return glue(code(node.text ?? ''));

  const text = escapeText(node.text ?? '', style.tier);
  return stack.some((mark) => mark.type === 'link') ? glue(text) : text;
}

const EMPHASIS = new Set(['code', 'bold', 'italic', 'strike']);

/* A delimiter run next to a space can not open or close emphasis, so `_ a_`
   is plain text. Spaces at the edge of a marked run move out of the marks
   the neighbouring node does not share. Code keeps its spaces. */
function expelSpaces(nodes: JNode[]): JNode[] {
  return nodes.flatMap((node, index) =>
    expel(node, nodes[index - 1], nodes[index + 1]),
  );
}

function expel(node: JNode, before?: JNode, after?: JNode): JNode[] {
  const marks = node.marks ?? [];
  if (node.type !== 'text' || marks.some((m) => m.type === 'code'))
    return [node];

  const text = node.text ?? '';
  const lead = /^\s*/.exec(text)?.[0] ?? '';
  const trail = text.length > lead.length ? (/\s*$/.exec(text)?.[0] ?? '') : '';
  const body = text.slice(lead.length, text.length - trail.length);
  const shared = (other?: JNode) =>
    marks.filter((m) => other?.marks?.some((o) => same(m, o)));

  const out: JNode[] = [];
  if (lead) out.push(withMarks({ type: 'text', text: lead }, shared(before)));
  if (body) out.push(withMarks({ type: 'text', text: body }, marks));
  if (trail) out.push(withMarks({ type: 'text', text: trail }, shared(after)));
  return out;
}

function opener(mark: JMark, italic = '_'): string {
  const delim = mark.attrs?.delim as string | undefined;
  switch (mark.type) {
    case 'bold':
      return delim ?? '**';
    case 'italic':
      return delim ?? italic;
    case 'strike':
      return delim ?? '~~';
    case 'link':
      return '[';
    case 'jsx':
      return String(mark.attrs?.open);
    default:
      throw new Error(`unknown mark ${mark.type}`);
  }
}

function closer(mark: JMark, italic = '_'): string {
  if (mark.type === 'jsx') return glue(String(mark.attrs?.close));
  if (mark.type !== 'link') return opener(mark, italic);

  const close = mark.attrs?.close as string | null | undefined;
  if (close) return glue(close);

  const href = String(mark.attrs?.href ?? '').replace(
    /[ <>]/g,
    encodeURIComponent,
  );
  return `](${href})`;
}

function same(a: JMark, b: JMark): boolean {
  return (
    a.type === b.type &&
    JSON.stringify(a.attrs ?? {}) === JSON.stringify(b.attrs ?? {})
  );
}

/* A code span's fence is one backtick longer than the longest run inside it,
   padded with a space when the code starts or ends with a backtick. */
function code(text: string): string {
  const runs = (text.match(/`+/g) ?? []).map((run) => run.length);
  const fence = '`'.repeat(Math.max(0, ...runs) + 1);
  const pad = /^`|`$|^ .* $/.test(text) ? ' ' : '';

  return `${fence}${pad}${text}${pad}${fence}`;
}

/* Tier 1 escapes what would read as markup where it stands. Tier 2, tried
   when tier 1 reads back differently, escapes every markdown character. */
function escapeText(text: string, tier: number): string {
  const flat = text.replace(/[ \t\n]+/g, ' ');
  if (tier === 2) return flat.replace(/[\\`*_[\]<>{}~&!#|:.()+-]/g, '\\$&');

  let out = '';
  for (let i = 0; i < flat.length; i++) {
    const char = flat[i] as string;
    const prev = i ? flat[i - 1] : undefined;
    const next = flat[i + 1];
    out += needsEscape(char, prev, next, flat.slice(i)) ? `\\${char}` : char;
  }

  return out;
}

function needsEscape(
  char: string,
  prev: string | undefined,
  next: string | undefined,
  rest: string,
): boolean {
  const space = (c?: string) => c === ' ';
  const word = (c?: string) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

  switch (char) {
    case '\\':
    case '`':
    case '<':
    case '{':
    case '}':
      return true;
    case '[':
      return next === '^';
    case ']':
      return next === '(' || next === '[' || next === ':';
    case '*':
    case '~':
      return !(space(prev) && space(next));
    case '_':
      return !(space(prev) && space(next)) && !(word(prev) && word(next));
    case '&':
      return /^&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);/i.test(rest);
    default:
      return false;
  }
}

/* Text at the start of a line must not read as a list, quote or heading. */
function escapeLineStart(text: string): string {
  return text
    .replace(/^(\d+)([.)])(?= |$)/, '$1\\$2')
    .replace(/^([#>+-])(?= |$|#)/, '\\$1');
}

function glue(source: string): string {
  return source.replaceAll(' ', GLUE);
}

function unglue(text: string): string {
  return text.replaceAll(GLUE, ' ');
}

/* Breaks only at spaces outside links, components, code and atoms. A word
   that would start a line as markup stays on the line before. */
function wrap(text: string, width: number): string {
  const words = text.split(' ').filter(Boolean).map(unglue);
  if (width <= 0) return words.join(' ');

  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const fits = !line || line.length + 1 + word.length <= width;
    if (fits || LINE_START_SYNTAX.test(word)) {
      line = line ? `${line} ${word}` : word;
    } else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);

  return lines.join('\n');
}

/** Whether markdown parses back to the same block as node. */
export function readsAs(
  text: string,
  node: JNode,
  definitions: string,
): boolean {
  const read = readBlock(text, definitions);
  return read !== undefined && sameBlock(read, node);
}

/* The one block the text parses to, read with the file's definitions. */
function readBlock(text: string, definitions: string): JNode | undefined {
  try {
    const root = parse(definitions ? `${text}\n\n${definitions}` : text);
    const [only, ...others] = (root.children ?? []).filter(
      (child) =>
        child.type !== 'definition' && child.type !== 'footnoteDefinition',
    );
    if (!only || others.length) return undefined;

    return blockNode(only, { file: text, unprefix: (source) => source });
  } catch {
    return undefined;
  }
}

function sameBlock(a: JNode, b: JNode): boolean {
  if (a.type !== b.type) return false;

  switch (a.type) {
    case 'horizontalRule':
      return true;
    case 'heading':
      return (
        Number(a.attrs?.level) === Number(b.attrs?.level) &&
        canonical(a.content ?? []) === canonical(b.content ?? [])
      );
    case 'codeBlock':
      return (
        plainText(a) === plainText(b) &&
        (a.attrs?.language ?? null) === (b.attrs?.language ?? null)
      );
    case 'table':
      return sameTable(a, b);
    default:
      return canonical(a.content ?? []) === canonical(b.content ?? []);
  }
}

function plainText(node: JNode): string {
  return (node.content ?? []).map((n) => n.text ?? '').join('');
}

function sameTable(a: JNode, b: JNode): boolean {
  const cells = (node: JNode) =>
    (node.content ?? []).map((row) =>
      (row.content ?? []).map((cell) =>
        canonical(cell.content?.[0]?.content ?? []),
      ),
    );
  const columns = a.content?.[0]?.content?.length ?? 0;

  return (
    JSON.stringify(cells(a)) === JSON.stringify(cells(b)) &&
    JSON.stringify(columnAlign(a, columns)) ===
      JSON.stringify(columnAlign(b, columns))
  );
}

/** A run of text with the markup that wraps it, or an atom or hard break
    by its key alone. */
interface Run {
  text?: string;
  key: string;
  code?: boolean;
}

/* What a reader sees: text with runs of space collapsed, each run with the
   markup that wraps it, atoms by their source. Spaces at a run's edge count
   as outside it, the way a save writes them. */
export function canonical(nodes: JNode[]): string {
  const items = runs(nodes);
  const trimmed = items.map((_, i) => trimRun(items, i));
  return JSON.stringify(trimmed.filter((item) => item.text !== ''));
}

function runs(nodes: JNode[]): Run[] {
  const items: Run[] = [];

  for (const node of expelSpaces(nodes)) {
    const marks = node.marks ?? [];
    const key = markKey(marks);
    if (node.type === 'hardBreak') {
      items.push({ key: '\n' });
      continue;
    }
    if (node.type === 'source') {
      items.push({ key: `${key}\u0003${node.attrs?.source}` });
      continue;
    }

    const code = marks.some((m) => m.type === 'code');
    const text = code
      ? (node.text ?? '')
      : (node.text ?? '').replace(/[ \t\n]+/g, ' ');
    const last = items.at(-1);
    if (last?.text !== undefined && last.key === key) last.text += text;
    else items.push({ text, key, code });
  }

  return items;
}

/* Emphasis is keyed by kind, so `*a*` and `_a_` read the same; a link or
   component by its source. */
function markKey(marks: JMark[]): string {
  return marks
    .map((m) =>
      EMPHASIS.has(m.type) ? m.type : `${opener(m)}\u0001${unglue(closer(m))}`,
    )
    .sort()
    .join('\u0002');
}

/* Spaces at the start or end of a line do not show. */
function trimRun(items: Run[], i: number): Run {
  const item = items[i] as Run;
  if (item.text === undefined || item.code) return item;

  let text = item.text;
  if (i === 0 || items[i - 1]?.key === '\n') text = text.trimStart();
  if (i === items.length - 1 || items[i + 1]?.key === '\n')
    text = text.trimEnd();

  return { ...item, text };
}

function parse(text: string): MdNode {
  return mdxToMdast(text, PARSE) as unknown as MdNode;
}

/* The chain of block nodes from the root down to the deepest one that spans
   start..end: a list of one item spans the same range as the item. */
function locate(
  root: MdNode,
  start: number,
  end: number,
): MdNode[] | undefined {
  if (root.type === 'paragraph' || root.type === 'heading') return undefined;

  for (const child of root.children ?? []) {
    const from = child.position?.start.offset ?? -1;
    const to = child.position?.end.offset ?? -1;
    if (from > start || to < end) continue;

    const below = locate(child, start, end);
    if (below) return [root, ...below];
    if (from === start && to === end) return [root, child];
  }

  return undefined;
}

function offset(node: MdNode, side: 'start' | 'end'): number {
  const value = node.position?.[side].offset;
  if (value == null) throw new Error('the parser gave no position');
  return value;
}

function locked(reason: string): { ok: false; reason: string } {
  return { ok: false, reason };
}
