import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSatteriProcessor } from '@astrojs/markdown-satteri';
import type { AstroIntegration } from 'astro';
import { annotate } from './annotate.ts';
import { findBlock, writeBlock } from './document.ts';
import {
  componentForm,
  type Form,
  fields,
  fillForm,
  frontmatterForm,
} from './fields.ts';
import { assetFile, placeImage } from './images.ts';
import { componentNames, withImport } from './imports.ts';
import { newPost } from './posts.ts';
import type { Create, Created, Opened, Save, Saved } from './protocol.ts';
import sourceRanges from './source-ranges.ts';

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

interface Paths {
  src: string;
  posts: string;
}

type Handler = (
  req: IncomingMessage,
  res: ServerResponse,
  paths: Paths,
) => Promise<void>;

/* `astro dev` only: tags post blocks with their source range, serves
   /__editor/block to read and replace one block or a set of fields, and adds
   the Edit post app to the dev toolbar. A build gets none of it. */
export default function postEditor(): AstroIntegration {
  const paths: Paths = { src: '', posts: '' };

  return {
    name: 'post-editor',
    hooks: {
      'astro:config:setup'({ command, config, addDevToolbarApp }) {
        if (command !== 'dev') return;

        const { processor } = config.markdown;
        if (!processor || !isSatteriProcessor(processor))
          throw new Error('the post editor needs the satteri processor');
        processor.options.hastPlugins.push(sourceRanges);

        paths.src = fileURLToPath(config.srcDir);
        paths.posts = resolve(paths.src, 'content/posts') + sep;

        addDevToolbarApp({
          id: 'post-editor',
          name: 'Edit post',
          icon: ICON,
          entrypoint: new URL('./toolbar/index.ts', import.meta.url),
        });
      },

      'astro:server:setup'({ server }) {
        server.middlewares.use('/__editor/block', route(block, paths));
        server.middlewares.use('/__editor/post', route(create, paths));
      },
    },
  };
}

/* `dev:host` serves the site to the LAN; only this machine may write. */
function route(handler: Handler, paths: Paths) {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (!LOOPBACK.includes(req.socket.remoteAddress ?? ''))
      return reply(res, 403, { error: 'the editor answers localhost only' });

    handler(req, res, paths).catch((error: Error) =>
      reply(res, 500, { error: error.message }),
    );
  };
}

async function block(
  req: IncomingMessage,
  res: ServerResponse,
  paths: Paths,
): Promise<void> {
  if (req.method === 'GET') return open(req, res, paths);
  if (req.method === 'POST') return save(req, res, paths);
  reply(res, 405, { error: 'use GET or POST' });
}

/* GET answers with the fields of a component or the frontmatter, else with
   the document of the block. */
async function open(
  req: IncomingMessage,
  res: ServerResponse,
  paths: Paths,
): Promise<void> {
  const query = new URL(req.url ?? '', 'http://localhost').searchParams;
  const file = postPath(query.get('file'), paths.posts);
  const start = Number(query.get('start'));
  const end = Number(query.get('end'));
  const text = await readFile(file, 'utf8');

  const form = query.has('frontmatter')
    ? frontmatterForm(text)
    : componentForm(text, start, end);
  if (form?.ok) return reply(res, 200, describe(form.form, text, file, paths));
  if (form) return reply(res, 200, form satisfies Opened);

  const found = findBlock(text, start, end);
  if (!found.ok) return reply(res, 200, found satisfies Opened);

  reply(res, 200, {
    ok: true,
    kind: 'block',
    doc: found.block.doc,
    raw: text.slice(start, end),
  } satisfies Opened);
}

function describe(
  form: Form,
  text: string,
  file: string,
  paths: Paths,
): Opened {
  return {
    ok: true,
    kind: 'fields',
    start: form.start,
    end: form.end,
    raw: text.slice(form.start, form.end),
    fields: fields(form).map((field) => {
      const path = field.image && assetFile(field.value, file, paths.src);
      return path ? { ...field, preview: `/@fs${path}` } : field;
    }),
  };
}

/* POST writes fields, an annotation or a block, unless the range no longer
   holds the text the page loaded. */
async function save(
  req: IncomingMessage,
  res: ServerResponse,
  paths: Paths,
): Promise<void> {
  const edit = JSON.parse(await body(req)) as Save;
  const file = postPath(edit.file, paths.posts);
  const text = await readFile(file, 'utf8');
  if (text.slice(edit.start, edit.end) !== edit.raw)
    return reply(res, 409, { error: 'the file changed since you opened it' });

  const written = edit.values
    ? await saveFields(edit, file, text, paths)
    : edit.annotate != null
      ? saveAnnotation(edit, text)
      : saveBlock(edit, text, paths);
  if ('error' in written) return reply(res, 422, written);
  if (written.text == null)
    return reply(res, 200, { changed: false } satisfies Saved);

  await writeFile(file, written.text);
  reply(res, 200, { changed: true } satisfies Saved);
}

/* The post's new text, undefined when the save changes nothing. */
type Written = { text?: string } | { error: string };

function saveAnnotation(edit: Save, text: string): Written {
  const wrapped = annotate(
    text,
    edit.start,
    edit.end,
    edit.doc ?? { type: 'doc' },
    edit.annotate ?? '',
  );
  return wrapped.ok ? { text: wrapped.text } : { error: wrapped.reason };
}

function saveBlock(edit: Save, text: string, paths: Paths): Written {
  const found = findBlock(text, edit.start, edit.end);
  if (!found.ok) return { error: found.reason };

  const { block } = found;
  const doc = edit.doc ?? block.doc;
  const before = writeBlock(block, block.doc);
  const after = writeBlock(block, doc);
  if (!after.ok) return { error: after.reason };
  if (before.ok && before.text === after.text) return {};

  let next = text.slice(0, block.start) + after.text + text.slice(block.end);
  for (const name of componentNames(doc))
    if (existsSync(resolve(paths.src, `components/mdx/${name}.astro`)))
      next = withImport(next, name, block.start).text;
  return { text: next };
}

async function saveFields(
  edit: Save,
  file: string,
  text: string,
  paths: Paths,
): Promise<Written> {
  const read = edit.frontmatter
    ? frontmatterForm(text)
    : componentForm(text, edit.start, edit.end);
  if (!read?.ok) return { error: read?.reason ?? 'not a component' };

  const values = [...(edit.values ?? [])];
  let image: Awaited<ReturnType<typeof placeImage>> | undefined;
  if (edit.upload) {
    const n = read.form.slots.findIndex((slot) => slot.image);
    const slot = read.form.slots[n];
    if (!slot) return { error: 'it has no image field' };

    image = await placeImage(slot.value, edit.upload, file, paths.src);
    if (!image.ok) return { error: image.reason };
    values[n] = image.importPath;
  }

  const filled = fillForm(text, read.form, values);
  if (!filled.ok) return { error: filled.reason };
  if (!filled.changed) return {};

  /* The asset lands first, so the post never imports a missing file. */
  if (image?.ok && image.data) await writeFile(image.path, image.data);
  return { text: filled.text };
}

/* POST { lang, title } writes a draft post and answers with its page. */
async function create(
  req: IncomingMessage,
  res: ServerResponse,
  paths: Paths,
): Promise<void> {
  if (req.method !== 'POST') return reply(res, 405, { error: 'use POST' });

  const { lang, title } = JSON.parse(await body(req)) as Create;
  const post = newPost(paths.posts, String(lang), String(title), new Date());
  if (!post.ok) return reply(res, 422, { error: post.reason });

  await writeFile(post.path, post.text, { flag: 'wx' });
  reply(res, 200, { url: post.url } satisfies Created);
}

function postPath(file: string | null, posts: string): string {
  const path = resolve(file ?? '');
  if (!path.startsWith(posts) || !/\.mdx?$/.test(path))
    throw new Error(`${file} is not a post`);
  return path;
}

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function reply(res: ServerResponse, status: number, data: object): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(data));
}
