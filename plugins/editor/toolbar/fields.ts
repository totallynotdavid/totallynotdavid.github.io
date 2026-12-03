import type { Opened, ShownField, Upload } from '../protocol.ts';
import { frameOf, imagePicker, replaceInPlace, shownImages } from './images.ts';
import { beside, under } from './place.ts';
import { close, keys, type Session, save, type Target } from './session.ts';
import { blockEnter, MOD } from './ui.ts';

/* A field whose value the page shows is edited where it shows: text in
   place, an image by a drop on it or a click. The rest go in a panel that
   floats beside the element, so the page keeps its layout. */
export function openFields(
  element: HTMLElement,
  clicked: HTMLElement,
  target: Target,
  block: Extract<Opened, { kind: 'fields' }>,
): Session {
  const pop = Object.assign(document.createElement('form'), {
    className: 'post-editor-pop',
  });
  const images = shownImages(element);
  const media = images[0];

  let upload: Upload | undefined;
  const submit = () =>
    save({ ...target, raw: block.raw, values: values(), upload });
  const page: Page = {
    element,
    images,
    taken: new Set(),
    pop,
    submit,
    picked: (next) => {
      upload = next;
    },
  };

  const placed = block.fields.map((field) => placeField(field, page));
  const values = () => placed.map(({ read }) => read());
  const loaded = JSON.stringify(block.fields.map((field) => field.value));
  const spots = placed.flatMap(({ spot }) => (spot ? [spot] : []));

  const empty = !pop.childElementCount;
  showPanel(pop, submit);

  /* With no field in the panel it is only its buttons, so it sits under the
     last text field instead of beside the element. */
  const last = spots.at(-1)?.text;
  if (empty && last) {
    pop.classList.add('compact');
    under(pop, last);
  } else {
    const anchor = target.frontmatter
      ? (element.closest('header') ?? element)
      : element;
    beside(pop, anchor, media && frameOf(media, element));
  }

  firstField(spots, clicked, pop)?.focus();

  return {
    dirty: () => !!upload || JSON.stringify(values()) !== loaded,
    restore() {
      pop.remove();
      for (const { restore } of placed) restore?.();
    },
  };
}

/* What the fields of one component are placed against. Each image field
   takes the next of `images`, and each text field shown in place adds its
   element to `taken`. */
interface Page {
  element: HTMLElement;
  images: HTMLElement[];
  taken: Set<HTMLElement>;
  pop: HTMLElement;
  submit: () => void;
  picked: (upload: Upload) => void;
}

interface Placed {
  /* The field's current value. An image keeps its path; the upload carries
     the new file. */
  read: () => string;
  spot?: Spot;
  restore?: () => void;
}

/* The element that shows a value, and the text typed in it. */
interface Spot {
  shown: HTMLElement;
  text: HTMLElement;
}

/* Edits the field where the page shows it, or else in the panel. */
function placeField(field: ShownField, page: Page): Placed {
  if (field.image) return placeImage(field, page);

  const shown = shownAt(page.element, field.value, page.taken);
  if (shown) {
    const { text, restore } = editInPlace(shown, page.submit);
    return {
      read: () => typed(text, field.value),
      spot: { shown, text },
      restore,
    };
  }

  const area = textArea(field.value);
  page.pop.append(row(field.label, area));
  return { read: () => area.value };
}

function placeImage(field: ShownField, page: Page): Placed {
  const read = () => field.value;

  const shown = page.images.shift();
  if (shown)
    return { read, restore: replaceInPlace(shown, field, page.picked) };

  page.pop.append(row(field.label, imagePicker(field, page.picked)));
  return { read };
}

function showPanel(pop: HTMLElement, submit: () => void): void {
  pop.append(actions(submit));
  pop.addEventListener('submit', (event) => {
    event.preventDefault();
    submit();
  });
  keys(pop, { save: submit });

  document.body.append(pop);
}

/* The text the click landed on, else the first text in place, else the
   panel's first field. */
function firstField(
  spots: Spot[],
  clicked: HTMLElement,
  pop: HTMLElement,
): HTMLElement | null | undefined {
  return (
    spots.find(({ shown }) => shown.contains(clicked))?.text ??
    spots[0]?.text ??
    pop.querySelector('textarea')
  );
}

function row(label: string, field: HTMLElement): HTMLElement {
  const element = document.createElement('label');
  element.append(
    Object.assign(document.createElement('span'), { textContent: label }),
    field,
  );
  return element;
}

/* A textarea that grows with its text. */
function textArea(value: string): HTMLTextAreaElement {
  const area = Object.assign(document.createElement('textarea'), {
    value,
    rows: 1,
  });
  const fit = () => {
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  };

  area.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return area;
}

/* The element inside the component, outside any block of its own, whose
   whole text is the value. */
function shownAt(
  element: HTMLElement,
  value: string,
  taken: Set<HTMLElement>,
): HTMLElement | undefined {
  const text = value.trim();
  if (!text) return;

  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || taken.has(parent)) continue;
    if (parent.closest('[data-src]') !== element) continue;
    if (parent.textContent?.trim() !== text) continue;

    taken.add(parent);
    return parent;
  }
}

/* The value typed in place; text the page only spaced differently counts
   as unchanged. */
function typed(spot: HTMLElement, value: string): string {
  const text = (spot.textContent ?? '').trim();
  return text === value.trim() ? value : text;
}

/* The spot's text moves into an inline span, so the tint follows the lines
   of text and not the spot's padding. */
function editInPlace(
  spot: HTMLElement,
  submit: () => void,
): { text: HTMLElement; restore: () => void } {
  const before = [...spot.childNodes].map((node) => node.cloneNode(true));
  const text = Object.assign(document.createElement('span'), {
    className: 'post-editor-inline',
    contentEditable: 'plaintext-only',
    textContent: spot.textContent?.trim() ?? '',
  });

  text.addEventListener('keydown', blockEnter);
  keys(text, { save: submit });
  spot.replaceChildren(text);

  return { text, restore: () => spot.replaceChildren(...before) };
}

function actions(submit: () => void): HTMLElement {
  const cancel = Object.assign(document.createElement('button'), {
    type: 'button',
    textContent: 'Cancel',
    title: 'Esc',
  });
  cancel.addEventListener('click', close);

  const ok = Object.assign(document.createElement('button'), {
    type: 'submit',
    textContent: 'Save',
    title: `${MOD}+Enter`,
  });
  ok.addEventListener('click', (event) => {
    event.preventDefault();
    submit();
  });

  const row = Object.assign(document.createElement('div'), {
    className: 'actions',
  });
  row.append(cancel, ok);
  return row;
}
