import { type Editor, getMarkRange } from '@tiptap/core';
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
      const tag = String(current.attrs.open);
      const now = [...tag.matchAll(ATTRIBUTE)][n];
      if (now?.index == null) return;

      const quote = value.includes('"') ? "'" : '"';
      if (value.includes(quote)) return;

      const written = `${now[1]}=${quote}${value}${quote}`;
      return {
        open:
          tag.slice(0, now.index) +
          written +
          tag.slice(now.index + now[0].length),
      };
    },
  }));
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

  const buttons = FORMATS.map(({ mark, label, title }) => {
    const button = Object.assign(document.createElement('button'), {
      type: 'button',
      textContent: label,
      title,
    });
    button.dataset.mark = mark;
    button.addEventListener('click', () => toggle(editor, mark, marks));
    bar.append(button);
    return button;
  });

  const place = () => {
    const { selection } = editor.state;
    bar.hidden =
      !editor.isFocused ||
      selection.empty ||
      !(selection instanceof TextSelection) ||
      editor.isActive('codeBlock');
    if (bar.hidden) return;

    for (const button of buttons)
      button.ariaPressed = `${isOn(editor, button.dataset.mark ?? '')}`;
    pin(bar, editor, selection.from, selection.to, 'above');
  };

  editor.on('selectionUpdate', place);
  editor.on('transaction', place);
  editor.on('focus', place);
  editor.on('blur', place);
  return bar;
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
  if (!on) {
    editor.chain().focus().setMark('jsx', HIGHLIGHT).run();
    return;
  }

  editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      const { from, to } = state.selection;
      /* Only highlights: another component around the text stays. */
      state.doc.nodesBetween(from, to, (node) => {
        for (const each of node.marks)
          if (each.type.name === 'jsx' && each.attrs.name === HIGHLIGHT.name)
            tr.removeMark(from, to, each);
      });
      return true;
    })
    .run();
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
