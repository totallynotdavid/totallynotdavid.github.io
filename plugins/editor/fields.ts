import { mdxToMdast } from 'satteri';
import { isMap, isScalar, parseDocument, type Scalar } from 'yaml';

/* The text a component takes as attributes, and a post's frontmatter, edited
   as named fields. Each field is a quoted value at a known range of the file;
   a save rewrites only the values that changed and keeps the rest of the
   source as written. */

export interface Field {
  label: string;
  value: string;
  /* The value is the path of an image the post imports. */
  image?: boolean;
}

interface Slot extends Field {
  from: number;
  to: number;
  write: (value: string) => string | undefined;
  /* An image attribute: the identifier between its braces, and where the
     import statement that names it ends. */
  ident?: { name: string; from: number; to: number; importEnd: number };
}

export interface Form {
  kind: 'component' | 'frontmatter';
  start: number;
  end: number;
  slots: Slot[];
}

type Read = { ok: true; form: Form } | { ok: false; reason: string };
export type Filled =
  | { ok: true; changed: false }
  | { ok: true; changed: true; text: string }
  | { ok: false; reason: string };

export function fields(form: Form): Field[] {
  return form.slots.map(({ label, value, image }) => ({ label, value, image }));
}

interface MdNode {
  type: string;
  name?: string | null;
  value?: unknown;
  attributes?: { type: string; name?: string; value?: unknown }[];
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/* The component element that spans exactly start..end, or undefined when
   that range holds something else. */
export function componentForm(
  text: string,
  start: number,
  end: number,
): Read | undefined {
  const root = mdxToMdast(text, { position: true }) as unknown as MdNode;
  const node = find(root, start, end);
  if (!node) return;

  const own = attributes(text, node);
  if (!own) return { ok: false, reason: 'its attributes could not be read' };

  const slots = [
    ...ownSlots(text, own),
    ...(node.children ?? []).flatMap((child) => childSlots(text, child)),
  ];
  if (!slots.length)
    return { ok: false, reason: `a ${node.name} has no text attributes` };

  return { ok: true, form: { kind: 'component', start, end, slots } };
}

/* The element's quoted attributes, and its image attributes. */
function ownSlots(text: string, own: Attribute[]): Slot[] {
  return own.flatMap((attribute) => {
    if (attribute.quote) return [attribute];
    if (!attribute.expr) return [];

    const image = imageSlot(text, attribute);
    return image ? [image] : [];
  });
}

/* The quoted attributes of an empty child element. A `set:text` or
   `set:html` takes the name of the child's slot. */
function childSlots(text: string, child: MdNode): Slot[] {
  if (!child.type.startsWith('mdxJsx') || child.children?.length) return [];

  const found = attributes(text, child);
  if (!found) return [];

  const slot = found.find((a) => a.label === 'slot')?.value;
  return found
    .filter((attribute) => attribute.quote && attribute.label !== 'slot')
    .map((attribute) => {
      const content = /^set:(text|html)$/.test(attribute.label);
      const label = content && slot ? slot : `${child.name} ${attribute.label}`;
      return { ...attribute, label };
    });
}

function find(node: MdNode, start: number, end: number): MdNode | undefined {
  if (
    node.type === 'mdxJsxFlowElement' &&
    node.position?.start.offset === start &&
    node.position?.end.offset === end
  )
    return node;
  for (const child of node.children ?? []) {
    const found = find(child, start, end);
    if (found) return found;
  }
}

interface Attribute extends Slot {
  quote?: string;
  expr?: boolean;
}

const NAME = /[A-Za-z_:][\w:.-]*/y;
const SPACE = /\s*/y;

/* The parser gives attributes no positions, so the opening tag is read again
   here. The result counts only when it agrees with the parser's names and
   values. */
function attributes(text: string, node: MdNode): Attribute[] | undefined {
  const at = node.position?.start.offset;
  if (at == null || text[at] !== '<') return;

  const head = /<[A-Za-z][\w.:-]*/y;
  head.lastIndex = at;
  if (!head.exec(text)) return;

  const found: Attribute[] = [];
  let i = skipSpace(text, head.lastIndex);
  while (text[i] !== '>' && !text.startsWith('/>', i)) {
    const read = readAttribute(text, i);
    if (!read) return;

    found.push(read.attribute);
    i = skipSpace(text, read.end);
  }

  return agrees(node.attributes ?? [], found) ? found : undefined;
}

/* One attribute from `from`, and where it ends. */
function readAttribute(
  text: string,
  from: number,
): { attribute: Attribute; end: number } | undefined {
  NAME.lastIndex = from;
  const name = NAME.exec(text)?.[0];
  if (!name) return;

  let i = skipSpace(text, NAME.lastIndex);
  if (text[i] !== '=') return { attribute: attribute(name, '', i, i), end: i };

  i = skipSpace(text, i + 1);
  const quote = text[i] ?? '';
  if (quote === '"' || quote === "'") {
    const close = text.indexOf(quote, i + 1);
    if (close < 0) return;

    const value = text.slice(i + 1, close);
    return {
      attribute: {
        ...attribute(name, value, i, close + 1),
        quote,
        write: (next) => quoted(next, quote),
      },
      end: close + 1,
    };
  }

  if (quote === '{') {
    const close = braceEnd(text, i);
    if (close < 0) return;

    const value = text.slice(i + 1, close);
    return {
      attribute: { ...attribute(name, value, i + 1, close), expr: true },
      end: close + 1,
    };
  }
}

function skipSpace(text: string, from: number): number {
  SPACE.lastIndex = from;
  SPACE.exec(text);
  return SPACE.lastIndex;
}

function agrees(
  parsed: NonNullable<MdNode['attributes']>,
  found: Attribute[],
): boolean {
  return (
    parsed.length === found.length &&
    parsed.every(
      (a, n) =>
        a.type === 'mdxJsxAttribute' &&
        a.name === found[n]?.label &&
        (typeof a.value !== 'string' || a.value === found[n]?.value),
    )
  );
}

function attribute(
  label: string,
  value: string,
  from: number,
  to: number,
): Attribute {
  return { label, value, from, to, write: () => undefined };
}

function braceEnd(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

/* A JSX string has no escapes, so a value takes the other quote when it
   holds this one, and can not hold both. */
function quoted(value: string, quote: string): string | undefined {
  if (!value.includes(quote)) return quote + value + quote;
  const other = quote === '"' ? "'" : '"';
  if (!value.includes(other)) return other + value + other;
}

/* `src={pics}` where the post has `import pics from "...";`: the field is
   the import's path. */
function imageSlot(text: string, attribute: Attribute): Slot | undefined {
  const name = attribute.value.trim();
  if (!/^[A-Za-z_]\w*$/.test(name)) return;

  const statement = new RegExp(
    `^import\\s+${name}\\s+from\\s+(['"])([^'"\\n]+)\\1;?`,
    'dm',
  ).exec(text);
  const path = statement?.indices?.[2];
  if (!statement || !path) return;

  const quote = statement[1] ?? '"';
  return {
    label: attribute.label,
    value: statement[2] ?? '',
    image: true,
    from: path[0] - 1,
    to: path[1] + 1,
    write: (value) => quoted(value, quote),
    ident: {
      name,
      from: attribute.from,
      to: attribute.to,
      importEnd: statement.index + statement[0].length,
    },
  };
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/d;

/* The top-level text values of the frontmatter. */
export function frontmatterForm(text: string): Read {
  const match = FRONTMATTER.exec(text);
  const body = match?.indices?.[1];
  if (!match || !body)
    return { ok: false, reason: 'the post has no frontmatter' };

  const document = parseDocument(match[1] ?? '');
  if (document.errors.length || !isMap(document.contents))
    return { ok: false, reason: 'its frontmatter does not parse' };

  const slots: Slot[] = [];
  for (const { key, value } of document.contents.items) {
    if (!isScalar(key) || !isScalar(value)) continue;
    if (typeof value.value !== 'string' || !value.range) continue;
    const style = value.type;
    slots.push({
      label: String(key.value),
      value: value.value,
      from: body[0] + value.range[0],
      to: body[0] + value.range[1],
      write: (next) => yamlScalar(next, style),
    });
  }

  return {
    ok: true,
    form: { kind: 'frontmatter', start: 0, end: body[1], slots },
  };
}

/* A value keeps its quoting style where that style can hold it. */
function yamlScalar(value: string, style?: Scalar.Type): string {
  const oneLine = !value.includes('\n');
  if (style === 'PLAIN' && oneLine) {
    const back = parseDocument(`x: ${value}`);
    if (!back.errors.length && back.get('x') === value) return value;
  }

  if (style === 'QUOTE_SINGLE' && oneLine)
    return `'${value.replaceAll("'", "''")}'`;
  return JSON.stringify(value);
}

interface Edit {
  from: number;
  to: number;
  insert: string;
}

/* Writes the values into the text. It refuses unless the new text reads back
   with exactly those values. */
export function fillForm(text: string, form: Form, values: string[]): Filled {
  if (values.length !== form.slots.length)
    return { ok: false, reason: 'the fields changed since you opened them' };

  const edits: Edit[] = [];
  for (const [n, slot] of form.slots.entries()) {
    const value = values[n] ?? '';
    if (value === slot.value) continue;

    const insert = slot.write(value);
    if (insert == null)
      return {
        ok: false,
        reason: `${slot.label} can not hold both kinds of quote`,
      };
    edits.push(...slotEdits(text, slot, insert));
  }
  if (!edits.length) return { ok: true, changed: false };

  const next = applyEdits(text, form, edits);
  if (!readsBack(next, form.kind, values))
    return { ok: false, reason: 'the new values did not read back' };

  return { ok: true, changed: true, text: next.text };
}

/* An image whose old import another element still uses gets an import of
   its own. */
function slotEdits(text: string, slot: Slot, insert: string): Edit[] {
  const { ident } = slot;
  if (!ident || used(text, ident.name) <= 1)
    return [{ from: slot.from, to: slot.to, insert }];

  const name = freeName(text, ident.name);
  return [
    {
      from: ident.importEnd,
      to: ident.importEnd,
      insert: `\nimport ${name} from ${insert};`,
    },
    { from: ident.from, to: ident.to, insert: name },
  ];
}

/* The edited text, and where the form's range moved to. */
function applyEdits(
  text: string,
  form: Form,
  edits: Edit[],
): { text: string; start: number; end: number } {
  let next = text;
  let { start, end } = form;

  for (const edit of edits.sort((a, b) => b.from - a.from)) {
    next = next.slice(0, edit.from) + edit.insert + next.slice(edit.to);

    const delta = edit.insert.length - (edit.to - edit.from);
    if (edit.to <= start) start += delta;
    if (edit.to <= end) end += delta;
  }

  return { text: next, start, end };
}

function readsBack(
  next: { text: string; start: number; end: number },
  kind: Form['kind'],
  values: string[],
): boolean {
  const back =
    kind === 'frontmatter'
      ? frontmatterForm(next.text)
      : componentForm(next.text, next.start, next.end);

  return (
    !!back?.ok &&
    back.form.slots.length === values.length &&
    back.form.slots.every((slot, n) => slot.value === values[n])
  );
}

/* Attribute expressions that are the bare identifier. */
function used(text: string, name: string): number {
  return text.match(new RegExp(`\\{\\s*${name}\\s*\\}`, 'g'))?.length ?? 0;
}

function freeName(text: string, name: string): string {
  for (let n = 2; ; n++)
    if (!new RegExp(`\\b${name}${n}\\b`).test(text)) return `${name}${n}`;
}
