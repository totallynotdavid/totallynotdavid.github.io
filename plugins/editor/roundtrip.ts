import { globSync, readFileSync } from 'node:fs';
import { getSchema } from '@tiptap/core';
import { defineHastPlugin, mdxToJs } from 'satteri';
import { findBlock, type JNode, writeBlock } from './document.ts';
import { withImport } from './imports.ts';
import { extensions } from './schema.ts';
import { EDITABLE } from './source-ranges.ts';

/* Opens every block the page tags, the way the browser does: the server's
   document goes through the editor's schema and back. It fails when a block
   does not survive that trip, or when a small edit could not be written.
   Blocks that write back with other line breaks or escapes are counted; they
   change only when edited. */

const schema = getSchema(extensions);
const count = { opened: 0, exact: 0, rewrapped: 0, rewritten: 0, failed: 0 };
const locks = new Map<string, number>();
const TEXTBLOCKS = new Set(['paragraph', 'heading', 'codeBlock']);

for (const path of globSync('src/content/posts/*/*.mdx')) {
  const file = readFileSync(path, 'utf8');
  for (const [start, end] of spans(file)) {
    const found = findBlock(file, start, end);
    if (!found.ok) {
      locks.set(found.reason, (locks.get(found.reason) ?? 0) + 1);
      continue;
    }
    const { block } = found;
    count.opened++;
    const doc = schema.nodeFromJSON(block.doc).toJSON() as JNode;
    const original = writeBlock(block, block.doc);
    const loaded = writeBlock(block, doc);
    const edited = writeBlock(block, appendWord(doc));
    const fail = (why: string) => {
      count.failed++;
      console.log(`${path}:${block.start} ${why}`);
    };
    if (!original.ok) fail(original.reason);
    else if (!loaded.ok || loaded.text !== original.text)
      fail('changes when it passes through the schema');
    else if (!edited.ok) fail(`can not take an edit: ${edited.reason}`);
    else {
      const raw = file.slice(block.start, block.end);
      const flat = (text: string) => text.replace(/\s+/g, ' ');
      if (original.text === raw) count.exact++;
      else if (flat(original.text) === flat(raw)) count.rewrapped++;
      else {
        count.rewritten++;
        console.log(`${path}:${block.start} rewrites as\n  ${original.text}`);
      }
    }
  }
  checkImports(path, file);
}
console.log(count);
for (const [reason, n] of locks) console.log(`locked (${n}): ${reason}`);
if (count.failed) process.exit(1);

function spans(file: string): [number, number][] {
  const found: [number, number][] = [];
  mdxToJs(file, {
    hastPlugins: [
      defineHastPlugin({
        name: 'spans',
        options: { position: true },
        element: {
          filter: EDITABLE,
          visit(node) {
            const start = node.position?.start.offset;
            const end = node.position?.end.offset;
            if (start != null && end != null) found.push([start, end]);
          },
        },
      }),
    ],
  });
  return found;
}

/* Drops each component import and adds it back the way a save does, before
   the first block. The post must still compile with that block in place. */
function checkImports(path: string, file: string): void {
  const [first] = spans(file);
  if (!first) return;
  for (const [line, name = ''] of file.matchAll(
    /^import (\w+) from "@\/components\/mdx\/\w+\.astro";\n/gm,
  )) {
    const stripped = file.replace(line, '');
    const start = first[0] - line.length;
    const added = withImport(stripped, name, start);
    const fail = (why: string) => {
      count.failed++;
      console.log(`${path} import ${name}: ${why}`);
    };
    if (added.text.slice(start + added.length) !== stripped.slice(start))
      fail('moves the block');
    else
      try {
        mdxToJs(added.text);
      } catch (error) {
        fail(`does not compile: ${(error as Error).message}`);
      }
  }
}

/* Adds a word to the first textblock, inside a table's first cell if need be. */
function appendWord(node: JNode): JNode {
  const content = node.content ?? [];
  if (TEXTBLOCKS.has(node.type ?? ''))
    return {
      ...node,
      content: [...content, { type: 'text', text: ' edited' }],
    };
  const [first = { type: 'paragraph' }, ...rest] = content;
  return { ...node, content: [appendWord(first), ...rest] };
}
