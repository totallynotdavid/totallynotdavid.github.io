// A heading is current once its top is within this many px of the viewport top.
const TOP_OFFSET = 96;
const FLASH_MS = 5100;

const slugFromHash = (hash: string): string =>
  decodeURIComponent(hash.replace('#', ''));

/**
 * Highlights the link of the section in view, and flashes a heading when the
 * reader jumps to it. Call `destroy` before the page is swapped out.
 */
export class TableOfContents {
  private readonly abort = new AbortController();
  private readonly headings: HTMLElement[];
  private readonly links: Map<string, HTMLElement>;
  private readonly announcementPrefix: string;
  private ticking = false;
  private flashed: HTMLElement | null = null;
  private flashTimeout: number | null = null;

  constructor(nav: HTMLElement) {
    this.announcementPrefix = nav.dataset.announcement ?? '';
    this.headings = Array.from(
      document.querySelectorAll<HTMLElement>('article h1[id], article h2[id]'),
    );
    this.links = new Map(
      Array.from(nav.querySelectorAll<HTMLElement>('a[href^="#"]')).map((a) => [
        slugFromHash(a.getAttribute('href') ?? ''),
        a,
      ]),
    );

    if (this.headings.length === 0) return;
    this.bindEvents();
    this.updateActive();
  }

  destroy(): void {
    this.abort.abort();
    if (this.flashTimeout) window.clearTimeout(this.flashTimeout);
  }

  private bindEvents(): void {
    const { signal } = this.abort;

    const onScroll = (): void => {
      if (this.ticking) return;
      this.ticking = true;
      requestAnimationFrame(() => {
        this.updateActive();
        this.ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true, signal });
    window.addEventListener('resize', onScroll, { signal });

    for (const link of this.links.values()) {
      link.addEventListener(
        'click',
        () => {
          const slug = slugFromHash(link.getAttribute('href') ?? '');
          this.announce(slug);
          requestAnimationFrame(() => this.flash(slug));
        },
        { signal },
      );
    }

    window.addEventListener(
      'hashchange',
      () => {
        const slug = slugFromHash(location.hash);
        this.announce(slug);
        this.flash(slug);
      },
      { signal },
    );
  }

  private updateActive(): void {
    let current = '';
    for (const heading of this.headings) {
      if (heading.getBoundingClientRect().top - TOP_OFFSET > 0) break;
      current = heading.id;
    }

    for (const [slug, link] of this.links) {
      const isActive = slug === current;
      link.classList.toggle('active', isActive);
      if (isActive) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  }

  private announce(slug: string): void {
    const heading = document.getElementById(slug);
    if (!heading) return;

    const message = document.createElement('div');
    message.setAttribute('aria-live', 'polite');
    message.setAttribute('aria-atomic', 'true');
    message.className = 'sr-only';
    message.textContent = `${this.announcementPrefix} ${heading.textContent}`;
    document.body.appendChild(message);
    setTimeout(() => message.remove(), 1000);
  }

  private flash(slug: string): void {
    const heading = document.getElementById(slug);
    if (!heading) return;

    this.flashed?.classList.remove('target');
    if (this.flashTimeout) window.clearTimeout(this.flashTimeout);

    // Reading offsetWidth forces a reflow so the animation restarts.
    void heading.offsetWidth;
    heading.classList.add('target');
    this.flashed = heading;

    this.flashTimeout = window.setTimeout(() => {
      heading.classList.remove('target');
      this.flashed = null;
      this.flashTimeout = null;
    }, FLASH_MS);
  }
}

let current: TableOfContents | null = null;

/** Binds the table of contents on every page load of the ClientRouter. */
export function mountTableOfContents(): void {
  document.addEventListener('astro:page-load', () => {
    current?.destroy();
    const nav = document.querySelector<HTMLElement>('nav[data-toc]');
    current = nav ? new TableOfContents(nav) : null;
  });

  document.addEventListener('astro:before-preparation', () => {
    current?.destroy();
    current = null;
  });
}
