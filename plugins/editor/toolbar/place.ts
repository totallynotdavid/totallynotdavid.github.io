import type { Editor } from '@tiptap/core';

/* Annotation.astro moves its comment beside the text above this width. */
export const WIDE_PX = 1080;

const PANEL = 288;
const GAP = 24;
/* The width the image's drop chip takes at the frame's top-left corner. */
const CHIP = 248;

/* A panel beside the element when the margin holds it, else over the
   corner of the element's image when the image is wide enough to keep its
   drop chip clear, else below the element at its width. */
export function beside(
  panel: HTMLElement,
  element: HTMLElement,
  image: HTMLElement | undefined,
): void {
  const rect = element.getBoundingClientRect();
  const frame = image?.getBoundingClientRect();
  const room = document.documentElement.clientWidth;

  let width = Math.min(rect.width, room - 32);
  let top = rect.bottom + 12;
  let left = Math.max(rect.left, 16);

  if (room - rect.right >= PANEL + 2 * GAP) {
    width = PANEL;
    top = rect.top + parseFloat(getComputedStyle(element).paddingTop);
    left = rect.right + GAP;
  } else if (frame && frame.width >= PANEL + CHIP) {
    width = PANEL;
    top = frame.top + 12;
    left = frame.right - 12 - width;
  }

  Object.assign(panel.style, {
    width: `${width}px`,
    top: `${top + window.scrollY}px`,
    left: `${Math.min(left, room - 16 - width) + window.scrollX}px`,
  });
}

/* A panel of buttons only, under the field and lined up with its end. */
export function under(panel: HTMLElement, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  const room = document.documentElement.clientWidth;
  const left = Math.min(
    Math.max(rect.right - panel.offsetWidth, 16),
    room - 16 - panel.offsetWidth,
  );

  Object.assign(panel.style, {
    top: `${rect.bottom + window.scrollY + 8}px`,
    left: `${left + window.scrollX}px`,
  });
}

/* The block's controls sit in the margin at its first line when the window
   is wide and the margin holds them. Otherwise they float under the block,
   over the next one, so the page does not move. */
export function placeDock(dock: HTMLElement, text: HTMLElement): void {
  const room =
    document.documentElement.clientWidth - text.getBoundingClientRect().right;
  const wide =
    window.innerWidth > WIDE_PX && room >= dock.offsetWidth + 2 * GAP;
  dock.classList.toggle('beside', wide);

  const line = firstLine(text);
  const parent = dock.offsetParent?.getBoundingClientRect();
  const height = Number.parseFloat(getComputedStyle(text).lineHeight) || 0;
  const middle =
    line && parent
      ? line.top + line.height / 2 - parent.top
      : text.offsetTop + height / 2;

  dock.style.top = wide ? `${middle - dock.offsetHeight / 2}px` : '';
}

/* The box of the block's first character: below a code block's padding, in
   a table's first cell. */
function firstLine(text: HTMLElement): DOMRect | undefined {
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.textContent?.trim()
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP,
  });

  const node = walker.nextNode();
  if (!node) return;

  const range = document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, 1);
  return range.getClientRects()[0];
}

/* Places a bar inside the host, above or below the text from `from` to
   `to`. On one line it is centred on the text; over several it starts at
   the text's start above, or ends at its end below. */
export function pin(
  bar: HTMLElement,
  editor: Editor,
  from: number,
  to: number,
  side: 'above' | 'below',
): void {
  const host = bar.offsetParent?.getBoundingClientRect();
  if (!host) return;

  const start = editor.view.coordsAtPos(from);
  const end = editor.view.coordsAtPos(to);
  const width = bar.offsetWidth;

  const wanted =
    start.top === end.top
      ? (start.left + end.right - width) / 2
      : side === 'above'
        ? start.left
        : end.right - width;
  const room = document.documentElement.clientWidth;
  const left = Math.min(Math.max(wanted, 16), room - 16 - width);

  const top =
    side === 'above' ? start.top - bar.offsetHeight - 8 : end.bottom + 8;

  Object.assign(bar.style, {
    top: `${top - host.top}px`,
    left: `${left - host.left}px`,
  });
}
