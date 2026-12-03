import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSatteriProcessor } from '@astrojs/markdown-satteri';
import type { AstroIntegration } from 'astro';
import { annotate } from './annotate.ts';
import { findBlock, type JNode, writeBlock } from './document.ts';
import {
  componentForm,
  type Form,
  fields,
  fillForm,
  frontmatterForm,
} from './fields.ts';
import { assetFile, placeImage, type Upload } from './images.ts';
import { componentNames, withImport } from './imports.ts';
import { newPost } from './posts.ts';
import sourceRanges from './source-ranges.ts';

/* `astro dev` only: tags post blocks with their source range, serves
   /__editor/block to read and replace one block or a set of fields, and adds
   the Edit post app to the dev toolbar. A build gets none of it. */
export default function postEditor(): AstroIntegration {
  const paths = { src: '', posts: '' };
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
          icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
          entrypoint: new URL('./toolbar.ts', import.meta.url),
        });
      },
      'astro:server:setup'({ server }) {
        const route =
          (serve: typeof handle) =>
          (req: IncomingMessage, res: ServerResponse) => {
            /* `dev:host` serves the site to the LAN; only this machine may write. */
            const peer = req.socket.remoteAddress ?? '';
            if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer))
              return reply(res, 403, {
                error: 'the editor answers localhost only',
              });
            serve(req, res, paths).catch((error: Error) =>
              reply(res, 500, { error: error.message }),
            );
          };
        server.middlewares.use('/__editor/block', route(handle));
        server.middlewares.use('/__editor/post', route(create));
      },
    },
  };
}

interface Paths {
  src: string;
  posts: string;
}

interface Save {
  file: string;
  start: number;
  end: number;
  raw: string;
  doc?: JNode;
  frontmatter?: boolean;
  values?: string[];
  upload?: Upload;
  /* The note of a new annotation around the paragraph. */
  annotate?: string;
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  paths: Paths,
): Promise<void> {
  if (req.method === 'GET') {
    const query = new URL(req.url ?? '', 'http://localhost').searchParams;
    const file = postPath(query.get('file'), paths.posts);
    const start = Number(query.get('start'));
    const end = Number(query.get('end'));
    const text = await readFile(file, 'utf8');
    const form = query.has('frontmatter')
      ? frontmatterForm(text)
      : componentForm(text, start, end);
    if (form) {
      if (!form.ok) return reply(res, 200, form);
      return reply(res, 200, describe(form.form, text, file, paths.src));
    }
    const found = findBlock(text, start, end);
    if (!found.ok) return reply(res, 200, found);
    return reply(res, 200, {
      ok: true,
      kind: 'block',
      doc: found.block.doc,
      raw: text.slice(start, end),
    });
  }

  if (req.method === 'POST') {
    const save = JSON.parse(await body(req)) as Save;
    const file = postPath(save.file, paths.posts);
    const text = await readFile(file, 'utf8');
    if (text.slice(save.start, save.end) !== save.raw)
      return reply(res, 409, { error: 'the file changed since you opened it' });
    if (save.values) return saveFields(res, save, file, text, paths.src);
    if (save.annotate != null) {
      const wrapped = annotate(
        text,
        save.start,
        save.end,
        save.doc ?? { type: 'doc' },
        save.annotate,
      );
      if (!wrapped.ok) return reply(res, 422, { error: wrapped.reason });
      await writeFile(file, wrapped.text);
      return reply(res, 200, { changed: true });
    }
    const found = findBlock(text, save.start, save.end);
    if (!found.ok) return reply(res, 422, { error: found.reason });
    const { block } = found;
    const before = writeBlock(block, block.doc);
    const after = writeBlock(block, save.doc ?? block.doc);
    if (!after.ok) return reply(res, 422, { error: after.reason });
    if (before.ok && before.text === after.text)
      return reply(res, 200, { changed: false });
    let next = text.slice(0, block.start) + after.text + text.slice(block.end);
    for (const name of componentNames(save.doc ?? block.doc))
      if (existsSync(resolve(paths.src, `components/mdx/${name}.astro`)))
        next = withImport(next, name, block.start).text;
    await writeFile(file, next);
    return reply(res, 200, { changed: true });
  }

  reply(res, 405, { error: 'use GET or POST' });
}

/* POST { lang, title } writes a draft post and answers with its page. */
async function create(
  req: IncomingMessage,
  res: ServerResponse,
  paths: Paths,
): Promise<void> {
  if (req.method !== 'POST') return reply(res, 405, { error: 'use POST' });
  const { lang, title } = JSON.parse(await body(req)) as {
    lang: string;
    title: string;
  };
  const post = newPost(paths.posts, String(lang), String(title), new Date());
  if (!post.ok) return reply(res, 422, { error: post.reason });
  await writeFile(post.path, post.text, { flag: 'wx' });
  reply(res, 200, { url: post.url });
}

/* An image field also carries a URL the dev server shows the image at. */
function describe(form: Form, text: string, file: string, src: string) {
  return {
    ok: true,
    kind: 'fields',
    start: form.start,
    end: form.end,
    raw: text.slice(form.start, form.end),
    fields: fields(form).map((field) => {
      const path = field.image && assetFile(field.value, file, src);
      return path ? { ...field, preview: `/@fs${path}` } : field;
    }),
  };
}

async function saveFields(
  res: ServerResponse,
  save: Save,
  file: string,
  text: string,
  src: string,
): Promise<void> {
  const read = save.frontmatter
    ? frontmatterForm(text)
    : componentForm(text, save.start, save.end);
  if (!read?.ok)
    return reply(res, 422, { error: read?.reason ?? 'not a component' });
  const values = [...(save.values ?? [])];
  let image: Awaited<ReturnType<typeof placeImage>> | undefined;
  if (save.upload) {
    const n = read.form.slots.findIndex((slot) => slot.image);
    const slot = read.form.slots[n];
    if (!slot) return reply(res, 422, { error: 'it has no image field' });
    image = await placeImage(slot.value, save.upload, file, src);
    if (!image.ok) return reply(res, 422, { error: image.reason });
    values[n] = image.importPath;
  }
  const filled = fillForm(text, read.form, values);
  if (!filled.ok) return reply(res, 422, { error: filled.reason });
  if (!filled.changed) return reply(res, 200, { changed: false });
  /* The asset lands first, so the post never imports a missing file. */
  if (image?.ok && image.data) await writeFile(image.path, image.data);
  await writeFile(file, filled.text);
  reply(res, 200, { changed: true });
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
