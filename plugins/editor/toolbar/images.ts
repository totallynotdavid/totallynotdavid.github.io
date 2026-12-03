import type { ShownField, Upload } from '../protocol.ts';
import { say } from './ui.ts';

/* The images the component itself shows, outside any block of its own, as
   the <picture> that holds each one when there is one. */
export function shownImages(element: HTMLElement): HTMLElement[] {
  return [...element.querySelectorAll('img')]
    .filter((image) => image.closest('[data-src]') === element)
    .map((image) => image.closest('picture') ?? image);
}

/* The box the page draws around an image: the nearest rounded wrapper inside
   the component, else the image. */
export function frameOf(media: HTMLElement, element: HTMLElement): HTMLElement {
  for (
    let each: HTMLElement | null = media;
    each && each !== element;
    each = each.parentElement
  )
    if (getComputedStyle(each).borderTopLeftRadius !== '0px') return each;

  return media;
}

/* The image on the page takes a file dropped on it or picked with a click,
   and shows that file until the editor closes or the page reloads. */
export function replaceInPlace(
  media: HTMLElement,
  field: ShownField,
  picked: (upload: Upload) => void,
): () => void {
  const before = media.cloneNode(true);
  const frame = frameOf(
    media,
    media.closest<HTMLElement>('[data-src]') ?? media,
  );

  const chip = Object.assign(document.createElement('span'), {
    className: 'post-editor-controls',
    textContent: 'Drop an image, or click to replace',
  });
  const file = fileInput();
  const drop = Object.assign(document.createElement('label'), {
    className: 'post-editor-drop',
  });
  drop.append(chip, file);

  takeImage(drop, file, async (chosen) => {
    showImage(media, URL.createObjectURL(chosen));
    chip.textContent = `${chosen.name} replaces ${field.value.split('/').at(-1)}`;
    picked(await readUpload(chosen));
  });

  /* A drop that misses the image would open the file in the tab. */
  const missed = (event: DragEvent) => event.preventDefault();
  document.addEventListener('dragover', missed);
  document.addEventListener('drop', missed);

  const place = () => cover(drop, frame);
  document.body.append(drop);
  place();
  window.addEventListener('resize', place);

  return () => {
    window.removeEventListener('resize', place);
    document.removeEventListener('dragover', missed);
    document.removeEventListener('drop', missed);
    drop.remove();
    media.replaceWith(before);
  };
}

/* Lays the drop zone over the frame, corners and all. */
function cover(drop: HTMLElement, frame: HTMLElement): void {
  const rect = frame.getBoundingClientRect();

  Object.assign(drop.style, {
    top: `${rect.top + window.scrollY}px`,
    left: `${rect.left + window.scrollX}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    borderRadius: getComputedStyle(frame).borderRadius,
  });
}

/* A drop on the box or a click in it picks a file, so a component whose
   image the page does not show still takes one. */
export function imagePicker(
  field: ShownField,
  picked: (upload: Upload) => void,
): HTMLElement {
  const image = Object.assign(document.createElement('img'), {
    src: field.preview ?? '',
    alt: '',
  });
  const path = Object.assign(document.createElement('code'), {
    textContent: field.value,
  });
  const pick = Object.assign(document.createElement('span'), {
    className: 'pick',
    textContent: 'Replace…',
  });
  const file = fileInput();
  const box = Object.assign(document.createElement('div'), {
    className: 'image',
  });

  takeImage(box, file, async (chosen) => {
    image.src = URL.createObjectURL(chosen);
    path.textContent = `${chosen.name} (replaces ${field.value})`;
    picked(await readUpload(chosen));
  });

  /* The label around the box opens the file dialog on a click. */
  box.append(image, path, pick, file);
  return box;
}

function fileInput(): HTMLInputElement {
  return Object.assign(document.createElement('input'), {
    type: 'file',
    accept: 'image/*',
  });
}

/* Hands `take` the image picked in `input` or dropped on `zone`. */
function takeImage(
  zone: HTMLElement,
  input: HTMLInputElement,
  take: (image: File) => Promise<void>,
): void {
  const pick = (chosen: File | undefined) => {
    if (!chosen?.type.startsWith('image/')) return say('Drop an image file.');
    void take(chosen);
  };

  input.addEventListener('change', () => pick(input.files?.[0]));

  zone.addEventListener('dragover', (event) => {
    event.preventDefault();
    zone.classList.add('over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('over');
    pick(event.dataTransfer?.files[0]);
  });
}

/* Shows a local file in place of the image. The page's other sizes would
   win over the new source, so they go. */
function showImage(media: HTMLElement, url: string): void {
  for (const source of media.querySelectorAll('source')) source.remove();

  const image =
    media instanceof HTMLImageElement ? media : media.querySelector('img');
  image?.removeAttribute('srcset');
  if (image) image.src = url;
}

function readUpload(file: File): Promise<Upload> {
  return new Promise((done, fail) => {
    const reader = new FileReader();

    reader.addEventListener('load', () =>
      done({
        name: file.name,
        data: String(reader.result).replace(/^data:[^,]*,/, ''),
      }),
    );
    reader.addEventListener('error', () => fail(reader.error));

    reader.readAsDataURL(file);
  });
}
