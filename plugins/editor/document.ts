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

const PARSE = {
  position: true,
  features: { gfm: true, smartPunctuation: false },
} as const;
const WIDTH = 80;
const LINE_START_SYNTAX = /^(?:[-*+>]|#+|\d+[.)]|=+)$/;
const GLUE = '\u0000';

export function findBlock(file: string, start: number, end: number): Found {
  const root = parse(file);
  const path = locate(root, start, end);
  if (!path) return locked('the page is older than the file; reload it');
  let target = path.at(-1) as MdNode;
  if (target.type === 'listItem' || target.type === 'footnoteDefinition') {
    const first = target.children?.[0];
    if (first?.type !== 'paragraph')
      return locked(`it starts with a ${first?.type ?? 'blank line'}`);
    path.push(first);
    target = first;
  }
  if (!['paragraph', 'heading', 'code', 'table'].includes(target.type))
    return locked(`the editor does not open a ${target.type}`);

  const from = offset(target, 'start');
  const to = offset(target, 'end');
  const lineStart = file.lastIndexOf('\n', from - 1) + 1;
  const lead = file.slice(lineStart, from);
  const raw = file.slice(from, to);
  const next = raw.indexOf('\n');
  /* A paragraph's later lines may sit lazily under a quote or list; a code
     block's or table's lines all carry the container's prefix. */
  const textual = target.type === 'paragraph' || target.type === 'heading';
  const prefix =
    next < 0 || !textual
      ? lead.replace(/[^>]/g, ' ')
      : (/^[ \t>]*/.exec(raw.slice(next + 1))?.[0] ?? '');
  const unprefix = (source: string) =>
    source
      .split('\n')
      .map((line, i) =>
        i === 0
          ? line
          : line.startsWith(prefix)
            ? line.slice(prefix.length)
            : line.trimStart(),
      )
      .join('\n');

  let node: JNode;
  try {
    node = blockNode(target, file, unprefix);
  } catch (error) {
    return locked((error as Error).message);
  }

  const parent = path.at(-2);
  const list = path.at(-3);
  const tight = parent?.type === 'listItem' && list?.spread === false;
  const marker = /^(.*?)((?:[-*+]|\d+[.)]) +)$/.exec(lead);
  return {
    ok: true,
    block: {
      start: from,
      end: to,
      doc: { type: 'doc', content: [node] },
      prefix,
      width: textual ? layoutWidth(node, lead, raw, prefix) : WIDTH,
      item:
        tight && marker ? { indent: marker[1], marker: marker[2] } : undefined,
      noSplit:
        tight && (parent?.children?.length ?? 0) > 1
          ? 'a list item with a nested block can not be split'
          : undefined,
      table:
        target.type === 'table'
          ? tableLayout(unprefix(raw), target.align ?? [])
          : undefined,
      definitions: definitions(root),
    },
  };
}

/* An mdast block to the editor's node. `file` is the text the positions
   point into. */
function blockNode(
  node: MdNode,
  file: string,
  unprefix: (source: string) => string,
): JNode {
  const cells = (row: MdNode) => row.children ?? [];
  switch (node.type) {
    case 'heading':
      return {
        type: 'heading',
        attrs: { level: node.depth },
        content: inline(node.children ?? [], file, unprefix),
      };
    case 'paragraph':
      return {
        type: 'paragraph',
        content: inline(node.children ?? [], file, unprefix),
      };
    case 'code': {
      const lines = unprefix(
        file.slice(offset(node, 'start'), offset(node, 'end')),
      ).split('\n');
      const open = lines[0] ?? '';
      const run = FENCE.exec(open)?.[1];
      if (!run) throw new Error('it is an indented code block');
      const last = lines.at(-1) ?? '';
      const closed =
        lines.length > 1 &&
        new RegExp(`^ {0,3}\\${run[0]}{${run.length},}[ \\t]*$`).test(last);
      return {
        type: 'codeBlock',
        attrs: {
          language: node.lang ?? null,
          open,
          close: closed ? last : null,
        },
        content: node.value ? [{ type: 'text', text: node.value }] : [],
      };
    }
    case 'thematicBreak':
      return { type: 'horizontalRule' };
    case 'table': {
      const rows = node.children ?? [];
      const columns = cells(rows[0] ?? { type: 'tableRow' }).length;
      return {
        type: 'table',
        content: rows.map((row, r) => ({
          type: 'tableRow',
          content: Array.from({ length: columns }, (_, c) => {
            const cell = cells(row)[c];
            const content = cell
              ? inline(cell.children ?? [], file, unprefix)
              : [];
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
    default:
      throw new Error(`the editor does not open a ${node.type}`);
  }
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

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
function layoutWidth(
  node: JNode,
  lead: string,
  raw: string,
  prefix: string,
): number {
  if (node.type === 'heading') return 0;
  if (!raw.includes('\n') && lead.length + raw.length > WIDTH) return 0;
  for (let width = WIDTH; width <= 2 * WIDTH; width++) {
    const text = markdown(node, width - prefix.length);
    if (text?.replaceAll('\n', `\n${prefix}`) === raw) return width;
  }
  return WIDTH;
}

/* Inline mdast to ProseMirror nodes. Soft line breaks become spaces; the
   serializer wraps the text again. */
function inline(
  nodes: MdNode[],
  file: string,
  unprefix: (source: string) => string,
  marks: JMark[] = [],
): JNode[] {
  const out: JNode[] = [];
  const source = (node: MdNode) =>
    unprefix(file.slice(offset(node, 'start'), offset(node, 'end')));
  const atom = (node: MdNode, label: string, kind = node.type) =>
    out.push(
      withMarks(
        { type: 'source', attrs: { source: source(node), kind, label } },
        marks,
      ),
    );
  const wrap = (node: MdNode, mark: JMark) => {
    const children = node.children ?? [];
    out.push(...inline(children, file, unprefix, [...marks, mark]));
  };
  const tags = (node: MdNode) => {
    const children = node.children ?? [];
    const first = offset(children[0] as MdNode, 'start');
    const last = offset(children.at(-1) as MdNode, 'end');
    return {
      open: unprefix(file.slice(offset(node, 'start'), first)),
      close: unprefix(file.slice(last, offset(node, 'end'))),
    };
  };

  for (const node of nodes) {
    const start = offset(node, 'start');
    const empty = !node.children?.length;
    switch (node.type) {
      case 'text':
        out.push(
          withMarks(
            { type: 'text', text: (node.value ?? '').replace(/\n/g, ' ') },
            marks,
          ),
        );
        break;
      case 'emphasis':
        wrap(node, { type: 'italic', attrs: { delim: file[start] } });
        break;
      case 'strong':
        wrap(node, {
          type: 'bold',
          attrs: { delim: file.slice(start, start + 2) },
        });
        break;
      case 'delete':
        wrap(node, {
          type: 'strike',
          attrs: { delim: /^~+/.exec(file.slice(start))?.[0] },
        });
        break;
      case 'inlineCode':
        out.push(
          withMarks({ type: 'text', text: node.value }, [
            ...marks,
            { type: 'code' },
          ]),
        );
        break;
      case 'break':
        out.push({
          type: 'hardBreak',
          attrs: { source: source(node).replace(/\n$/, '') },
        });
        break;
      case 'link':
      case 'linkReference':
        if (empty || file[start] !== '[') atom(node, source(node), 'link');
        else
          wrap(node, {
            type: 'link',
            attrs: {
              href: node.url ?? `#${node.identifier}`,
              close: tags(node).close,
            },
          });
        break;
      case 'mdxJsxTextElement':
        if (empty || !node.name) atom(node, source(node), 'jsx');
        else
          wrap(node, {
            type: 'jsx',
            attrs: { name: node.name, ...tags(node) },
          });
        break;
      case 'footnoteReference':
        atom(node, node.identifier ?? '');
        break;
      case 'image':
        atom(node, node.alt || 'image');
        break;
      case 'mdxTextExpression':
        atom(node, source(node));
        break;
      default:
        throw new Error(`it holds a ${node.type} the editor does not handle`);
    }
  }
  return out;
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
    const text = STYLES.map((style) => write(node, block, style)).find(
      (text) => text !== undefined && readsAs(text, node, block.definitions),
    );
    if (text === undefined)
      return locked(`${name} would not read back the same`);
    const body = indent(text, block.prefix);
    if (index === 0) parts.push(body);
    else if (block.item)
      parts.push(
        `\n${block.item.indent}${nextMarker(block.item.marker, index)}${body}`,
      );
    else parts.push(`\n${block.prefix.trimEnd()}\n${block.prefix}${body}`);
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
    .map((line, i) =>
      i === 0 ? line : line ? prefix + line : prefix.trimEnd(),
    )
    .join('\n');
}

/* The opening line is kept as written, info string and all. Its fence grows
   past the longest run of the same character that opens a line of the code,
   so the code can not close it early. */
function fenced(node: JNode): string {
  const code = (node.content ?? []).map((n) => n.text ?? '').join('');
  const language = (node.attrs?.language as string | null) ?? '';
  const source = (node.attrs?.open as string | null) ?? '```';
  const run = FENCE.exec(source)?.[1] ?? '```';
  /* The info string's first word is the language; the rest (a title, say)
     stays only while the language does. */
  const info = source.slice(source.indexOf(run) + run.length).trim();
  const open = info.split(/\s/)[0] === language ? source : `${run}${language}`;
  const char = run[0] as '`' | '~';
  const inner = code
    .split('\n')
    .map((line) => (char === '`' ? /^ {0,3}(`+)/ : /^ {0,3}(~+)/).exec(line))
    .map((match) => match?.[1]?.length ?? 0);
  const fence = char.repeat(Math.max(run.length, ...inner.map((n) => n + 1)));
  const close = (node.attrs?.close as string | null) || run;
  const grow = (line: string) => line.replace(/[`~]+/, fence);
  return [grow(open), ...(code ? [code] : []), grow(close)].join('\n');
}

/* One line per row. A cell can hold no hard break, and its pipes are
   escaped, code spans included: GFM splits the row before it reads code. */
function table(
  node: JNode,
  layout: TableLayout | undefined,
  style: Style,
): string | undefined {
  const rows: string[][] = [];
  for (const row of node.content ?? []) {
    const cells: string[] = [];
    for (const cell of row.content ?? []) {
      const { colspan = 1, rowspan = 1 } = cell.attrs ?? {};
      if (colspan !== 1 || rowspan !== 1) return undefined;
      const content = cell.content?.[0]?.content ?? [];
      const segments = serialize(expelSpaces(content), style);
      if (segments.length > 1) return undefined;
      cells.push(escapePipes(unglue(segments[0]?.text ?? '')));
    }
    rows.push(cells);
  }
  const columns = Math.max(0, ...rows.map((cells) => cells.length));
  const align = columnAlign(node, columns);
  const padded = layout?.padded ?? true;
  const edges = layout?.edges ?? true;
  const widths = Array.from({ length: columns }, (_, c) =>
    padded ? Math.max(3, ...rows.map((cells) => width(cells[c] ?? ''))) : 3,
  );
  const pad = (text: string, c: number) => {
    const gap = (widths[c] ?? 0) - width(text);
    if (!padded || gap <= 0) return text;
    if (align[c] === 'right') return ' '.repeat(gap) + text;
    if (align[c] === 'center') {
      const left = Math.floor(gap / 2);
      return ' '.repeat(left) + text + ' '.repeat(gap - left);
    }
    return text + ' '.repeat(gap);
  };
  const line = (cells: string[]) => {
    const padded = Array.from({ length: columns }, (_, c) =>
      pad(cells[c] ?? '', c),
    );
    return edges ? `| ${padded.join(' | ')} |` : padded.join(' | ').trimEnd();
  };
  const dashes = (c: number) => {
    const n = widths[c] ?? 3;
    if (align[c] === 'left') return `:${'-'.repeat(n - 1)}`;
    if (align[c] === 'right') return `${'-'.repeat(n - 1)}:`;
    if (align[c] === 'center') return `:${'-'.repeat(n - 2)}:`;
    return '-'.repeat(n);
  };
  const keep =
    layout && !padded && JSON.stringify(layout.align) === JSON.stringify(align);
  const delimiter = keep
    ? layout.delimiter
    : line(Array.from({ length: columns }, (_, c) => dashes(c)));
  const [head = [], ...body] = rows;
  return [line(head), delimiter, ...body.map(line)].join('\n');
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
  const close = (keep: number) => {
    while (stack.length > keep)
      out += closer(stack.pop() as JMark, style.italic);
  };

  for (const [index, node] of nodes.entries()) {
    const marks = (node.marks ?? []).filter((mark) => mark.type !== 'code');
    let keep = 0;
    while (
      keep < stack.length &&
      marks.some((m) => same(m, stack[keep] as JMark))
    )
      keep++;
    close(keep);
    const extent = (mark: JMark) => {
      let n = index;
      while (nodes[n]?.marks?.some((m) => same(m, mark))) n++;
      return n;
    };
    const opening = marks
      .filter((mark) => !stack.some((m) => same(m, mark)))
      .sort((a, b) => extent(b) - extent(a));
    for (const mark of opening) {
      out += glue(opener(mark, style.italic));
      stack.push(mark);
    }

    if (node.type === 'hardBreak') {
      segments.push({ text: out, brk: String(node.attrs?.source ?? '\\') });
      out = '';
    } else if (node.type === 'source') {
      out += glue(String(node.attrs?.source ?? ''));
    } else if (node.marks?.some((mark) => mark.type === 'code')) {
      out += glue(code(node.text ?? ''));
    } else {
      const text = escapeText(node.text ?? '', style.tier);
      out += stack.some((mark) => mark.type === 'link') ? glue(text) : text;
    }
  }
  close(0);
  segments.push({ text: out, brk: '' });
  return segments.map(({ text, brk }) => ({ text: text.trim(), brk }));
}

const EMPHASIS = new Set(['code', 'bold', 'italic', 'strike']);

/* A delimiter run next to a space can not open or close emphasis, so `_ a_`
   is plain text. Spaces at the edge of a marked run move out of the marks
   the neighbouring node does not share. Code keeps its spaces. */
function expelSpaces(nodes: JNode[]): JNode[] {
  const out: JNode[] = [];
  for (const [index, node] of nodes.entries()) {
    const marks = node.marks ?? [];
    if (node.type !== 'text' || marks.some((m) => m.type === 'code')) {
      out.push(node);
      continue;
    }
    const text = node.text ?? '';
    const lead = /^\s*/.exec(text)?.[0] ?? '';
    const trail =
      text.length > lead.length ? (/\s*$/.exec(text)?.[0] ?? '') : '';
    const body = text.slice(lead.length, text.length - trail.length);
    const shared = (other?: JNode) =>
      marks.filter((m) => other?.marks?.some((o) => same(m, o)));
    if (lead)
      out.push(
        withMarks({ type: 'text', text: lead }, shared(nodes[index - 1])),
      );
    if (body) out.push(withMarks({ type: 'text', text: body }, marks));
    if (trail)
      out.push(
        withMarks({ type: 'text', text: trail }, shared(nodes[index + 1])),
      );
  }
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
  const longest = Math.max(
    0,
    ...(text.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = '`'.repeat(longest + 1);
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
    if (fits || LINE_START_SYNTAX.test(word))
      line = line ? `${line} ${word}` : word;
    else {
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
  let root: MdNode;
  try {
    root = parse(definitions ? `${text}\n\n${definitions}` : text);
  } catch {
    return false;
  }
  const [only, ...others] = (root.children ?? []).filter(
    (child) =>
      child.type !== 'definition' && child.type !== 'footnoteDefinition',
  );
  if (!only || others.length) return false;
  let read: JNode;
  try {
    read = blockNode(only, text, (s) => s);
  } catch {
    return false;
  }
  return sameBlock(read, node);
}

function sameBlock(a: JNode, b: JNode): boolean {
  if (a.type !== b.type) return false;
  const text = (node: JNode) =>
    (node.content ?? []).map((n) => n.text ?? '').join('');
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
        text(a) === text(b) &&
        (a.attrs?.language ?? null) === (b.attrs?.language ?? null)
      );
    case 'table': {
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
    default:
      return canonical(a.content ?? []) === canonical(b.content ?? []);
  }
}

/* What a reader sees: text with runs of space collapsed, each run with the
   markup that wraps it, atoms by their source. Emphasis is keyed by kind, so
   `*a*` and `_a_` read the same; a link or component by its source. Spaces
   at a run's edge count as outside it, the way a save writes them. */
export function canonical(nodes: JNode[]): string {
  const items: { text?: string; key: string; code?: boolean }[] = [];
  for (const node of expelSpaces(nodes)) {
    const marks = node.marks ?? [];
    const code = marks.some((m) => m.type === 'code');
    const key = marks
      .map((m) =>
        EMPHASIS.has(m.type)
          ? m.type
          : `${opener(m)}\u0001${unglue(closer(m))}`,
      )
      .sort()
      .join('\u0002');
    if (node.type === 'hardBreak') items.push({ key: '\n' });
    else if (node.type === 'source')
      items.push({ key: `${key}\u0003${node.attrs?.source}` });
    else {
      const text = code
        ? (node.text ?? '')
        : (node.text ?? '').replace(/[ \t\n]+/g, ' ');
      const last = items.at(-1);
      if (last?.text !== undefined && last.key === key) last.text += text;
      else items.push({ text, key, code });
    }
  }
  return JSON.stringify(
    items
      .map((item, i) => {
        if (item.text === undefined || item.code) return item;
        let text = item.text;
        if (i === 0 || items[i - 1]?.key === '\n') text = text.trimStart();
        if (i === items.length - 1 || items[i + 1]?.key === '\n')
          text = text.trimEnd();
        return { ...item, text };
      })
      .filter((item) => item.text !== ''),
  );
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
