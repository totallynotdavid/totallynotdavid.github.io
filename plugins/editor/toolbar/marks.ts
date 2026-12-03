import { type CommandProps, type Editor, getMarkRange } from '@tiptap/core';
import type { Mark, MarkType } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { pin } from './place.ts';
import { MOD } from './ui.ts';

interface Active {
  mark: Mark;
  from: number;
  to: number;
}

interface MarkField {
  label: string;
  value: string;
  set: (mark: Mark, value: string) => Record<string, unknown> | undefined;
}

const INLINE_LINK = /^\]\(\s*(<[^>]*>|[^\s)]*)([\s\S]*)\)$/;
const ATTRIBUTE = /([\w:.-]+)=("([^"]*)"|'([^']*)')/g;

/* The site's highlighter, a <Mark> with text. A save adds its import. */
const HIGHLIGHT = { name: 'Mark', open: '<Mark>', close: '</Mark>' };

const FORMATS: { mark: string; label: string; title: string }[] = [
  { mark: 'bold', label: 'B', title: `Bold, ${MOD}+B` },
  { mark: 'italic', label: 'I', title: `Italic, ${MOD}+I` },
  { mark: 'strike', label: 'S', title: 'Strikethrough' },
  { mark: 'code', label: 'Code', title: `Code, ${MOD}+E` },
  { mark: 'link', label: 'Link', title: `Link, ${MOD}+K` },
  { mark: 'jsx', label: 'Highlight', title: '<Mark>' },
];

/* A bar of inputs under the mark around the cursor. It is rebuilt only when
   the cursor moves to another mark, so typing in an input keeps its focus. */
export function markFields(editor: Editor): HTMLElement {
  const bar = Object.assign(document.createElement('div'), {
    className: 'post-editor-controls post-editor-float',
    hidden: true,
  });

  let key = '';

  const update = () => {
    const active = activeMark(editor);
    if (active) pin(bar, editor, active.from, active.to, 'below');

    const next = active ? `${active.mark.type.name}@${active.from}` : '';
    if (next === key) return;
    key = next;

    bar.replaceChildren();
    bar.hidden = !active;
    if (!active) return;

    requestAnimationFrame(() =>
      pin(bar, editor, active.from, active.to, 'below'),
    );
    for (const field of fieldsOf(active.mark))
      bar.append(...fieldInput(editor, active, field));
  };

  editor.on('selectionUpdate', update);
  editor.on('transaction', update);
  return bar;
}

function fieldInput(
  editor: Editor,
  active: Active,
  field: MarkField,
): [HTMLLabelElement, HTMLInputElement] {
  const label = Object.assign(document.createElement('label'), {
    textContent: field.label,
  });
  const input = Object.assign(document.createElement('input'), {
    value: field.value,
    placeholder: field.label,
    className: field.label === 'url' ? 'wide' : '',
  });

  input.addEventListener('input', () =>
    setMark(editor, active.from, (mark) => field.set(mark, input.value)),
  );
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    editor.commands.focus();
  });

  return [label, input];
}

/* The link or component mark around the selection, with its range. */
function activeMark(editor: Editor): Active | undefined {
  const { state } = editor;
  for (const name of ['link', 'jsx']) {
    const type = state.schema.marks[name] as MarkType;
    const range = getMarkRange(state.selection.$from, type);
    if (!range) continue;

    const mark = state.doc
      .nodeAt(range.from)
      ?.marks.find((each) => each.type === type);
    if (mark && fieldsOf(mark).length) return { mark, ...range };
  }
}

/* A link's URL, or the quoted attributes of a component's opening tag. */
function fieldsOf(mark: Mark): MarkField[] {
  if (mark.type.name === 'link') return [linkField(mark)];

  const open = String(mark.attrs.open ?? '');
  return [...open.matchAll(ATTRIBUTE)].map((match, n) => ({
    label: match[1] ?? '',
    value: match[3] ?? match[4] ?? '',
    set(current, value) {
      const tag = withAttribute(String(current.attrs.open), n, value);
      return tag === undefined ? undefined : { open: tag };
    },
  }));
}

/* The tag with its nth attribute set to the value, quoted with whichever
   quote the value does not hold. */
function withAttribute(
  tag: string,
  n: number,
  value: string,
): string | undefined {
  const found = [...tag.matchAll(ATTRIBUTE)][n];
  if (found?.index == null) return;

  const quote = value.includes('"') ? "'" : '"';
  if (value.includes(quote)) return;

  const written = `${found[1]}=${quote}${value}${quote}`;
  return (
    tag.slice(0, found.index) +
    written +
    tag.slice(found.index + found[0].length)
  );
}

function linkField(mark: Mark): MarkField {
  return {
    label: 'url',
    value: mark.attrs.href ?? '',
    set(current, href) {
      /* A title after the URL survives; a reference link becomes an inline
         one. */
      const found = INLINE_LINK.exec(current.attrs.close ?? '');
      const url = /[\s()<>]/.test(href) ? `<${href}>` : href;
      return { href, close: found ? `](${url}${found[2]})` : null };
    },
  };
}

/* Swaps the mark that starts at `from` for one with new attributes. */
function setMark(
  editor: Editor,
  from: number,
  change: (mark: Mark) => Record<string, unknown> | undefined,
): void {
  editor.commands.command(({ tr, state }) => {
    const node = state.doc.nodeAt(from);
    for (const mark of node?.marks ?? []) {
      const attrs = ['link', 'jsx'].includes(mark.type.name) && change(mark);
      if (!attrs) continue;

      const range = getMarkRange(state.doc.resolve(from), mark.type);
      if (!range) return false;

      tr.removeMark(range.from, range.to, mark).addMark(
        range.from,
        range.to,
        mark.type.create({ ...mark.attrs, ...attrs }),
      );
      return true;
    }
    return false;
  });
}

/* A bar above a selected run of text that adds or removes a mark. It is
   positioned inside the host, so it moves with the block. */
export function bubble(editor: Editor, marks: HTMLElement): HTMLElement {
  const bar = Object.assign(document.createElement('div'), {
    className: 'post-editor-controls post-editor-float post-editor-bubble',
    hidden: true,
  });
  bar.addEventListener('mousedown', (event) => event.preventDefault());

  const buttons = FORMATS.map((format) => formatButton(editor, format, marks));
  bar.append(...buttons);

  const place = () => {
    bar.hidden = !showsBubble(editor);
    if (bar.hidden) return;

    for (const button of buttons)
      button.ariaPressed = `${isOn(editor, button.dataset.mark ?? '')}`;

    const { from, to } = editor.state.selection;
    pin(bar, editor, from, to, 'above');
  };

  editor.on('selectionUpdate', place);
  editor.on('transaction', place);
  editor.on('focus', place);
  editor.on('blur', place);
  return bar;
}

function formatButton(
  editor: Editor,
  { mark, label, title }: (typeof FORMATS)[number],
  marks: HTMLElement,
): HTMLButtonElement {
  const button = Object.assign(document.createElement('button'), {
    type: 'button',
    textContent: label,
    title,
  });
  button.dataset.mark = mark;

  button.addEventListener('click', () => toggle(editor, mark, marks));
  return button;
}

/* A run of text is selected in a focused editor, outside code. */
function showsBubble(editor: Editor): boolean {
  const { selection } = editor.state;
  return (
    editor.isFocused &&
    !selection.empty &&
    selection instanceof TextSelection &&
    !editor.isActive('codeBlock')
  );
}

function isOn(editor: Editor, mark: string): boolean {
  return mark === 'jsx'
    ? editor.isActive('jsx', { name: HIGHLIGHT.name })
    : editor.isActive(mark);
}

function toggle(editor: Editor, mark: string, marks: HTMLElement): void {
  const on = isOn(editor, mark);

  if (mark === 'link') toggleLink(editor, on, marks);
  else if (mark === 'jsx') toggleHighlight(editor, on);
  else editor.chain().focus().toggleMark(mark).run();
}

function toggleLink(editor: Editor, on: boolean, marks: HTMLElement): void {
  if (on)
    editor.chain().focus().extendMarkRange('link').unsetMark('link').run();
  else addLink(editor, marks);
}

function toggleHighlight(editor: Editor, on: boolean): void {
  const chain = editor.chain().focus();
  if (on) chain.command(unhighlight).run();
  else chain.setMark('jsx', HIGHLIGHT).run();
}

/* Only highlights: another component around the text stays. */
function unhighlight({ tr, state }: CommandProps): boolean {
  const { from, to } = state.selection;

  state.doc.nodesBetween(from, to, (node) => {
    for (const mark of node.marks)
      if (mark.type.name === 'jsx' && mark.attrs.name === HIGHLIGHT.name)
        tr.removeMark(from, to, mark);
  });

  return true;
}

/* Mod-K links the selected text, or moves to the URL of the link the cursor
   is in. */
export function addLink(editor: Editor, bar: HTMLElement): void {
  if (!activeMark(editor)) {
    if (editor.state.selection.empty) return;
    editor.commands.setMark('link', { href: '', close: null });
  }
  bar.querySelector('input')?.focus();
}
