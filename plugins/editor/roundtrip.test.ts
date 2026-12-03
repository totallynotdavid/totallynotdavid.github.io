import { expect, test } from 'bun:test';
import { globSync, readFileSync } from 'node:fs';
import { getSchema } from '@tiptap/core';
import { defineHastPlugin, mdxToJs } from 'satteri';
import { findBlock, type JNode, writeBlock } from './document.ts';
import { withImport } from './imports.ts';
import { extensions } from './schema.ts';
import { EDITABLE } from './source-ranges.ts';

/* Opens every block the page tags, the way the browser does: the server's
   document goes through the editor's schema and back. A post fails when a
   block does not survive that trip, or when a small edit could not be written.
   Blocks that write back with other escapes are logged; they change only when
   edited. */

const schema = getSchema(extensions);
const TEXTBLOCKS = new Set(['paragraph', 'heading', 'codeBlock']);

for (const path of globSync('src/content/posts/*/*.mdx')) {
  test(path, () => {
    const file = readFileSync(path, 'utf8');
    expect([...blockFailures(path, file), ...importFailures(file)]).toEqual([]);
  });
}

function blockFailures(path: string, file: string): string[] {
  const failures: string[] = [];
  for (const [start, end] of spans(file)) {
    const found = findBlock(file, start, end);
    if (!found.ok) continue;
    const { block } = found;
    const doc = schema.nodeFromJSON(block.doc).toJSON() as JNode;
    const original = writeBlock(block, block.doc);
    const loaded = writeBlock(block, doc);
    const edited = writeBlock(block, appendWord(doc));
    const at = `block at ${block.start}`;
    if (!original.ok) failures.push(`${at}: ${original.reason}`);
    else if (!loaded.ok || loaded.text !== original.text)
      failures.push(`${at}: changes when it passes through the schema`);
    else if (!edited.ok)
      failures.push(`${at}: can not take an edit: ${edited.reason}`);
    else if (flat(original.text) !== flat(file.slice(block.start, block.end)))
      console.log(`${path}:${block.start} rewrites as\n  ${original.text}`);
  }
  return failures;
}

function flat(text: string): string {
  return text.replace(/\s+/g, ' ');
}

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
function importFailures(file: string): string[] {
  const failures: string[] = [];
  const [first] = spans(file);
  if (!first) return failures;
  for (const [line, name = ''] of file.matchAll(
    /^import (\w+) from "@\/components\/mdx\/\w+\.astro";\n/gm,
  )) {
    const stripped = file.replace(line, '');
    const start = first[0] - line.length;
    const added = withImport(stripped, name, start);
    if (added.text.slice(start + added.length) !== stripped.slice(start))
      failures.push(`import ${name}: moves the block`);
    else
      try {
        mdxToJs(added.text);
      } catch (error) {
        failures.push(
          `import ${name}: does not compile: ${(error as Error).message}`,
        );
      }
  }
  return failures;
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
