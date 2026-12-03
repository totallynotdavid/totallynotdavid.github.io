/* Shiki themes for code blocks: a muted palette, so code reads quieter than
   the prose around it. Every colour holds 4.5:1 against the block's surface
   in its scheme. */

interface Palette {
  plain: string;
  comment: string;
  punctuation: string;
  keyword: string;
  string: string;
  property: string;
  number: string;
  type: string;
}

const LIGHT: Palette = {
  plain: '#343740',
  comment: '#696e78',
  punctuation: '#62666f',
  keyword: '#8b42bd',
  string: '#147a65',
  property: '#2866ad',
  number: '#a8521c',
  type: '#b03d5c',
};

const DARK: Palette = {
  plain: '#d6d8de',
  comment: '#8d929c',
  punctuation: '#a0a5af',
  keyword: '#c49af0',
  string: '#5ec4a8',
  property: '#7fb2ec',
  number: '#e59a62',
  type: '#ec8aa3',
};

function theme(name: string, type: 'light' | 'dark', p: Palette) {
  const rule = (scope: string[], foreground: string) => ({
    scope,
    settings: { foreground },
  });

  return {
    name,
    type,
    colors: { 'editor.foreground': p.plain, 'editor.background': '#00000000' },
    tokenColors: [
      rule(['comment', 'punctuation.definition.comment'], p.comment),
      rule(['punctuation', 'meta.brace', 'keyword.operator'], p.punctuation),
      rule(
        ['keyword', 'storage.type', 'storage.modifier', 'keyword.operator.new'],
        p.keyword,
      ),
      rule(['string', 'punctuation.definition.string'], p.string),
      rule(
        [
          'entity.name.function',
          'support.function',
          'meta.object-literal.key',
          'support.type.property-name',
          'variable.other.property',
          'entity.other.attribute-name',
        ],
        p.property,
      ),
      rule(['constant.numeric', 'constant.language'], p.number),
      rule(
        [
          'entity.name.type',
          'entity.name.class',
          'support.class',
          'support.type',
          'entity.name.tag',
        ],
        p.type,
      ),
    ],
  };
}

export const codeThemes = {
  light: theme('site-light', 'light', LIGHT),
  dark: theme('site-dark', 'dark', DARK),
};
