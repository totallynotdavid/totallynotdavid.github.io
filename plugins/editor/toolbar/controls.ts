import type { Editor } from '@tiptap/core';
import { isInTable, selectionCell, TableMap } from '@tiptap/pm/tables';

type Align = 'left' | 'center' | 'right' | null;
const ALIGNS: Align[] = [null, 'left', 'center', 'right'];

const TABLE_ACTIONS: [string, (editor: Editor) => boolean][] = [
  ['+ row', (editor) => editor.chain().focus().addRowAfter().run()],
  ['− row', (editor) => editor.chain().focus().deleteRow().run()],
  ['+ column', (editor) => editor.chain().focus().addColumnAfter().run()],
  ['− column', (editor) => editor.chain().focus().deleteColumn().run()],
];

/* The controls a table or code block needs beyond typing: rows, columns and
   alignment for a table, the language for a code block. */
export function controls(
  editor: Editor,
  type?: string,
): HTMLElement | undefined {
  if (type !== 'table' && type !== 'codeBlock') return;

  const bar = Object.assign(document.createElement('div'), {
    className: 'post-editor-controls',
  });
  /* A press on a button would move focus, and the selection, out of the
     table. */
  bar.addEventListener('mousedown', (event) => {
    if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
  });

  if (type === 'codeBlock') addLanguage(bar, editor);
  else addTableButtons(bar, editor);
  return bar;
}

function addLanguage(bar: HTMLElement, editor: Editor): void {
  const input = Object.assign(document.createElement('input'), {
    id: 'post-editor-language',
    placeholder: 'none',
    value: editor.state.doc.firstChild?.attrs.language ?? '',
  });
  const label = Object.assign(document.createElement('label'), {
    htmlFor: input.id,
    textContent: 'language',
  });
  bar.append(label, input);

  input.addEventListener('input', () =>
    editor.commands.command(({ tr }) => {
      tr.setNodeAttribute(0, 'language', input.value.trim() || null);
      return true;
    }),
  );
}

function addTableButtons(bar: HTMLElement, editor: Editor): void {
  for (const [label, run] of TABLE_ACTIONS)
    bar.append(button(label, () => run(editor)));

  const align = button('', () => cycleAlign(editor));
  bar.append(align);

  const show = () => {
    align.textContent = `align ${column(editor)?.align ?? 'none'}`;
  };
  editor.on('transaction', show);
  show();
}

function button(label: string, run: () => void): HTMLButtonElement {
  const element = Object.assign(document.createElement('button'), {
    type: 'button',
    textContent: label,
  });

  element.addEventListener('click', run);
  return element;
}

/* The header cell of the column that holds the selection, and its alignment.
   The schema copies the header's alignment down the column. */
function column(editor: Editor): { head: number; align: Align } | undefined {
  const { state } = editor;
  if (!isInTable(state)) return;

  const $cell = selectionCell(state);
  const start = $cell.start(-1);
  const map = TableMap.get($cell.node(-1));
  const index = map.colCount($cell.pos - start);

  return {
    head: start + (map.map[index] ?? 0),
    align: $cell.nodeAfter?.attrs.align ?? null,
  };
}

function cycleAlign(editor: Editor): void {
  const found = column(editor);
  if (!found) return;

  const next = ALIGNS[(ALIGNS.indexOf(found.align) + 1) % ALIGNS.length];

  editor
    .chain()
    .focus()
    .command(({ tr }) => {
      tr.setNodeAttribute(found.head, 'align', next);
      return true;
    })
    .run();
}
