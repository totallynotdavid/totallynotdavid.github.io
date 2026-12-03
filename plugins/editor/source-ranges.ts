import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  defineHastPlugin,
  mdxToMdast,
  type PluginFactoryContext,
} from 'satteri';

export const EDITABLE = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'pre',
  'table',
];

/* Tags each text block of a post with the file it came from and its range
   there, so the dev editor can read and replace that exact slice. Astro hands
   the parser the body with its frontmatter either blanked or cut off; both
   change only a prefix, so the length difference maps offsets back to the
   file. A block whose mapped slice differs from what the parser saw is left
   untagged. */
export default function sourceRanges({
  fileURL,
  source,
}: PluginFactoryContext) {
  if (!fileURL) return null;

  const path = fileURLToPath(fileURL);
  if (!path.includes('/src/content/posts/')) return null;

  const file = readFileSync(path, 'utf8');
  const shift = file.length - source.length;
  if (shift < 0) return null;

  const fences = path.endsWith('.mdx') ? codeBlocks(source) : [];

  const range = (start?: number, end?: number) => {
    if (start == null || end == null) return undefined;

    const raw = source.slice(start, end);
    if (file.slice(start + shift, end + shift) !== raw) return undefined;

    return `${start + shift}-${end + shift}`;
  };

  return defineHastPlugin({
    name: 'source-ranges',
    options: { position: true },
    element: {
      filter: [...EDITABLE],
      visit(node, ctx) {
        let start = node.position?.start.offset;
        let end = node.position?.end.offset;

        /* The highlighter runs first and swaps each code block's <pre> for
           one without a position. Its text finds the fence it came from. */
        if (start == null && node.tagName === 'pre') {
          const text = ctx.textContent(node);
          const index = fences.findIndex((fence) => fence.value === text);
          if (index < 0) return;

          [start, end] = fences.splice(index, 1)[0]?.range ?? [];
        }

        const src = range(start, end);
        if (!src) return;

        ctx.setProperty(node, 'dataSrcFile', path);
        ctx.setProperty(node, 'dataSrc', src);
      },
    },
    /* A component gets the range as props. It shows on the page only when
       the component passes extra attributes on to its root element. */
    mdxJsxFlowElement: {
      filter: [],
      visit(node, ctx) {
        if (!/^[A-Z]/.test(node.name ?? '') || node.name === 'Fragment') return;

        const src = range(
          node.position?.start.offset,
          node.position?.end.offset,
        );
        if (!src) return;

        ctx.setAttribute(node, 'data-src-file', path);
        ctx.setAttribute(node, 'data-src', src);
      },
    },
  });
}

interface Fence {
  value: string;
  range: [number, number];
}

function codeBlocks(source: string): Fence[] {
  const fences: Fence[] = [];

  const walk = (node: MdastNode) => {
    const { start, end } = node.position ?? {};
    if (node.type === 'code' && start?.offset != null && end?.offset != null)
      fences.push({
        value: node.value ?? '',
        range: [start.offset, end.offset],
      });
    node.children?.forEach(walk);
  };
  walk(mdxToMdast(source, { position: true }) as unknown as MdastNode);

  return fences;
}

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}
