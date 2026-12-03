import { mdxToMdast } from 'satteri';

/* The imports of the site's MDX components that a save adds, such as
   `import Mark from "@/components/mdx/Mark.astro";` for a new highlight. */

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

interface MdNode {
  type: string;
  children?: MdNode[];
  position?: { end: { offset?: number } };
}

interface JsonNode {
  content?: JsonNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

/** The component names of the JSX marks in a document. A lowercase name is
    an HTML element and needs no import. */
export function componentNames(doc: JsonNode): Set<string> {
  const names = new Set<string>();

  const visit = (node: JsonNode) => {
    for (const mark of node.marks ?? []) {
      const name = mark.attrs?.name;
      if (
        mark.type === 'jsx' &&
        typeof name === 'string' &&
        /^[A-Z]/.test(name)
      )
        names.add(name);
    }
    node.content?.forEach(visit);
  };
  visit(doc);

  return names;
}

/** The text with an import of the component, unless the post imports a
    component by that name already. The import goes after the post's last
    import before `before`, or after the frontmatter, so it always moves
    `before` by `length`. */
export function withImport(
  text: string,
  name: string,
  before: number,
): { text: string; length: number } {
  if (new RegExp(`^import\\s+${name}\\s+from\\s`, 'm').test(text))
    return { text, length: 0 };

  const line = `import ${name} from "@/components/mdx/${name}.astro";`;
  const after = lastImportEnd(text, before);
  const at = after ?? FRONTMATTER.exec(text)?.[0].length ?? 0;
  const insert = after != null ? `\n${line}` : `\n${line}\n`;

  return {
    text: text.slice(0, at) + insert + text.slice(at),
    length: insert.length,
  };
}

/* Where the last import before `before` ends, or undefined when there is
   none. An ESM node's end takes in the blank lines after it. */
function lastImportEnd(text: string, before: number): number | undefined {
  const root = mdxToMdast(text, { position: true }) as unknown as MdNode;

  return root.children
    ?.filter((node) => node.type === 'mdxjsEsm')
    .map((node) => node.position?.end.offset ?? Infinity)
    .filter((end) => end <= before)
    .map((end) => text.slice(0, end).trimEnd().length)
    .at(-1);
}
