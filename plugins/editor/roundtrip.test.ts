import { expect, test } from 'bun:test';
import { globSync, readFileSync } from 'node:fs';
import { getSchema } from '@tiptap/core';
import { defineHastPlugin, mdxToJs } from 'satteri';
import { type Block, findBlock, type JNode, writeBlock } from './document.ts';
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

    const failure = blockFailure(path, file, found.block);
    if (failure) failures.push(failure);
  }

  return failures;
}

function blockFailure(
  path: string,
  file: string,
  block: Block,
): string | undefined {
  const doc = schema.nodeFromJSON(block.doc).toJSON() as JNode;
  const original = writeBlock(block, block.doc);
  const loaded = writeBlock(block, doc);
  const edited = writeBlock(block, appendWord(doc));

  const at = `block at ${block.start}`;
  if (!original.ok) return `${at}: ${original.reason}`;
  if (!loaded.ok || loaded.text !== original.text)
    return `${at}: changes when it passes through the schema`;
  if (!edited.ok) return `${at}: can not take an edit: ${edited.reason}`;

  if (flat(original.text) !== flat(file.slice(block.start, block.end)))
    console.log(`${path}:${block.start} rewrites as\n  ${original.text}`);
  return undefined;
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
  const [first] = spans(file);
  if (!first) return [];

  const imports = file.matchAll(
    /^import (\w+) from "@\/components\/mdx\/\w+\.astro";\n/gm,
  );
  return [...imports].flatMap(([line, name = '']) => {
    const failure = importFailure(file, line, name, first[0]);
    return failure ? [failure] : [];
  });
}

function importFailure(
  file: string,
  line: string,
  name: string,
  block: number,
): string | undefined {
  const stripped = file.replace(line, '');
  const start = block - line.length;
  const added = withImport(stripped, name, start);
  if (added.text.slice(start + added.length) !== stripped.slice(start))
    return `import ${name}: moves the block`;

  try {
    mdxToJs(added.text);
  } catch (error) {
    return `import ${name}: does not compile: ${(error as Error).message}`;
  }
  return undefined;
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
