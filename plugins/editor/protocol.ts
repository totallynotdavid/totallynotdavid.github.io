import type { JNode } from './document.ts';
import type { Field } from './fields.ts';
import type { Upload } from './images.ts';

/* What the toolbar and the dev server's /__editor endpoints send each other.
   The toolbar imports these as types only, so no server code reaches the
   browser. */

export type { Upload };

/* An image field also carries the URL the dev server shows the image at. */
export type ShownField = Field & { preview?: string };

/* GET /__editor/block?file&start&end[&frontmatter]: the block at that range
   as a document, or a component or frontmatter as fields. */
export type Opened =
  | { ok: true; kind: 'block'; doc: JNode; raw: string }
  | {
      ok: true;
      kind: 'fields';
      start: number;
      end: number;
      raw: string;
      fields: ShownField[];
    }
  | { ok: false; reason: string };

/* POST /__editor/block. `raw` is the source the block was opened from; the
   server refuses the save when the file no longer holds it there. */
export interface Save {
  file: string;
  start: number;
  end: number;
  raw: string;
  frontmatter?: boolean;
  doc?: JNode;
  values?: string[];
  upload?: Upload;
  /* The note of a new annotation around the paragraph. */
  annotate?: string;
}

export type Saved = { changed: boolean } | { error: string };

/* POST /__editor/post writes a draft and answers with its page. */
export interface Create {
  lang: string;
  title: string;
}

export type Created = { url: string } | { error: string };
