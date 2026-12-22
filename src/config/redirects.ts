import { DEFAULT_LANGUAGE, SITE_URL } from './site.ts';

const GALAXIA_SECTIONS = [
  'aprender',
  'basededatos',
  'biblioteca',
  'busqueda',
  'canales',
  'desarrollo',
  'discoteca',
  'diseno',
  'herramientas',
  'ia',
  'software',
  'utilidades',
];

// Galaxia was served from /urls/ until its repository was renamed.
// GitHub Pages does not redirect a renamed project site.
const galaxiaRedirects = Object.fromEntries(
  ['', ...GALAXIA_SECTIONS.map((section) => `${section}/`)].map((path) => [
    `/urls/${path}`,
    `${SITE_URL}/galaxia/${path}`,
  ]),
);

export const REDIRECTS = {
  '/': `/${DEFAULT_LANGUAGE}/`,
  ...galaxiaRedirects,
};
