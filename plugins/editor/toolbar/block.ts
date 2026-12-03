import { Editor } from '@tiptap/core';
import type { Opened } from '../protocol.ts';
import { extensions } from '../schema.ts';
import { SmartPunctuation } from '../smart.ts';
import { controls } from './controls.ts';
import { addLink, bubble, markFields } from './marks.ts';
import { placeDock, WIDE_PX } from './place.ts';
import { keys, type Session, save, type Target } from './session.ts';
import { blockEnter } from './ui.ts';

/* The children of a list item that end its first paragraph: a nested list or
   block stays on the page while the paragraph before it is edited. */
const BLOCK_TAGS = new Set([
  'UL',
  'OL',
  'P',
  'BLOCKQUOTE',
  'PRE',
  'DIV',
  'TABLE',
  'FIGURE',
]);

export function openEditor(
  element: HTMLElement,
  target: Target,
  block: Extract<Opened, { kind: 'block' }>,
): Session {
  const { host, restore } = mount(element);
  const editor = new Editor({
    element: host,
    extensions: [...extensions, SmartPunctuation],
    content: block.doc,
    /* The page's spacing rules, for the blocks a split or `# ` makes. */
    editorProps: {
      attributes: { class: element.tagName === 'LI' ? '' : 'prose' },
    },
  });

  const submit = () =>
    save({
      ...target,
      raw: block.raw,
      doc: editor.getJSON(),
      annotate: note?.comment(),
    });
  const bar = controls(editor, block.doc.content?.[0]?.type);
  const note = annotatable(element) ? annotation(editor, submit) : undefined;
  const marks = markFields(editor);

  /* The mark bars float at the text they act on. */
  const dock = Object.assign(document.createElement('div'), {
    className: 'post-editor-dock',
  });
  for (const each of [bar, note?.bar]) if (each) dock.append(each);
  host.append(dock, bubble(editor, marks), marks);
  placeDock(dock, editor.view.dom);

  let changed = false;
  editor.on('update', () => {
    changed = true;
  });
  editor.commands.focus('end');
  keys(host, { save: submit, link: () => addLink(editor, marks) });

  return {
    editor,
    dirty: () => changed || !!note?.comment(),
    restore() {
      note?.remove();
      restore();
    },
  };
}

/* A paragraph of the article itself, not one inside a component or list. */
function annotatable(element: HTMLElement): boolean {
  return element.tagName === 'P' && !!element.parentElement?.matches('.prose');
}

interface Annotation {
  bar: HTMLElement;
  comment: () => string | undefined;
  remove: () => void;
}

/* An Annotate button. It opens a note where the annotation's comment will
   show, and a save wraps the paragraph in an <Annotation> with that note. */
function annotation(editor: Editor, submit: () => void): Annotation {
  const bar = Object.assign(document.createElement('div'), {
    className: 'post-editor-controls',
  });
  bar.addEventListener('mousedown', (event) => event.preventDefault());
  const button = Object.assign(document.createElement('button'), {
    type: 'button',
    textContent: 'Annotate',
  });
  bar.append(button);

  let note: HTMLElement | undefined;

  const place = () => {
    if (!note) return;

    const rect = editor.view.dom.getBoundingClientRect();
    const page = document.documentElement.clientWidth;
    const wide = window.innerWidth > WIDE_PX;
    const width = wide ? Math.min(256, page - rect.right - 48) : 256;
    note.style.width = `${width}px`;

    /* Wide, the note is centred on the paragraph as the comment will be,
       but never over the controls above it in the margin. */
    const below = bar.getBoundingClientRect().bottom;
    const top = wide
      ? Math.max(rect.top + (rect.height - note.offsetHeight) / 2, below + 12)
      : below + 24;
    const left = wide ? rect.right + 32 : rect.left + (rect.width - width) / 2;
    Object.assign(note.style, {
      left: `${window.scrollX + left}px`,
      top: `${window.scrollY + top}px`,
      textAlign: wide ? 'left' : 'center',
    });
  };

  const remove = () => {
    note?.remove();
    note = undefined;
    button.textContent = 'Annotate';
  };

  button.addEventListener('click', () => {
    if (note) {
      remove();
      editor.commands.focus();
      return;
    }

    note = Object.assign(document.createElement('div'), {
      className: 'post-editor-note',
      contentEditable: 'plaintext-only',
    });
    note.dataset.placeholder = 'Write the note';
    note.addEventListener('keydown', blockEnter);
    keys(note, { save: submit });
    document.body.append(note);

    button.textContent = 'Remove note';
    place();
    note.focus();
  });
  editor.on('transaction', place);

  return {
    bar,
    comment: () => (note ? (note.textContent ?? '') : undefined),
    remove,
  };
}

interface Mounted {
  host: HTMLElement;
  restore: () => void;
}

/* Puts the editor where the block is and hides the block. */
function mount(element: HTMLElement): Mounted {
  const host = document.createElement('div');
  host.className = 'post-editor-host';
  return element.tagName === 'LI'
    ? mountInItem(element, host)
    : mountInPlace(element, host);
}

function mountInPlace(element: HTMLElement, host: HTMLElement): Mounted {
  /* A code block sits in a wrapper that holds its copy button, and a heading
     in one that draws its rule. */
  const shown = element.closest<HTMLElement>('code-block') ?? frame(element);

  /* The page's spacing rules match the block's tag and position, which the
     host does not share. A text block's padding moves to the host too; a code
     block or table keeps its own inside the editor. */
  const box = getComputedStyle(shown);
  const own = getComputedStyle(element);
  const text = element.tagName === 'P' || /^H\d$/.test(element.tagName);
  for (const side of ['Top', 'Bottom'] as const) {
    /* The wrapper has no border or padding, so the block's margin collapses
       through it and the larger of the two shows. */
    const margin = (style: CSSStyleDeclaration) =>
      Number.parseFloat(style[`margin${side}`]) || 0;
    host.style[`margin${side}`] = `${Math.max(margin(box), margin(own))}px`;
    if (text) host.style[`padding${side}`] = box[`padding${side}`];
  }

  shown.after(host);
  /* Inline: a display class such as Tailwind's `block` beats `hidden`. */
  shown.style.setProperty('display', 'none');

  return {
    host,
    restore() {
      host.remove();
      shown.style.removeProperty('display');
    },
  };
}

/* A list item hides only its text before the first nested block. */
function mountInItem(item: HTMLElement, host: HTMLElement): Mounted {
  const held = document.createElement('span');
  held.hidden = true;

  let child = item.firstChild;
  while (
    child &&
    !(child instanceof HTMLElement && BLOCK_TAGS.has(child.tagName))
  ) {
    const next = child.nextSibling;
    held.append(child);
    child = next;
  }
  if (child instanceof HTMLParagraphElement && !held.textContent?.trim())
    held.append(child);

  item.prepend(held, host);

  return {
    host,
    restore() {
      host.remove();
      held.replaceWith(...held.childNodes);
    },
  };
}

/* A heading's wrapper, such as H1.astro's, holds no text of its own. The
   editor draws the same rule, so the whole wrapper hides. */
function frame(element: HTMLElement): HTMLElement {
  const parent = element.parentElement;
  const heading = /^H\d$/.test(element.tagName);
  if (
    heading &&
    parent &&
    !parent.matches('.prose') &&
    parent.textContent?.trim() === element.textContent?.trim()
  )
    return parent;
  return element;
}
