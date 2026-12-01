import H1 from '@/components/ui/H1.astro';
import HrDots from '@/components/ui/HrDots.astro';
import Link from '@/components/ui/Link.astro';
import Pre from '@/components/ui/Pre.astro';

export const mdxComponents = {
  a: Link,
  h1: H1,
  hr: HrDots,
  pre: Pre,
};
