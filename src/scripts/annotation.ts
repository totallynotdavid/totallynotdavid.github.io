const BRACKET_WIDTH = 44;
const COMMENT_GAP = 14;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

interface AnnotationConfig {
  commentMaxWidth: number;
  mobileBreakpoint: number;
  horizontalSpacing: number;
  disableAnimation: boolean;
}

/** A hand-drawn look: every point moves a little on each draw. */
const wobble = (base: number, amount = 0.8): number =>
  base + (Math.random() - 0.5) * amount;

const safeSize = (value: number, fallback: number): number =>
  Number.isFinite(value) && value > 0 ? Math.max(value, 8) : fallback;

function verticalBracket(height: number): string {
  const h = safeSize(height, 50);
  const top = 4;
  const bottom = h - 4;
  const x = 26;
  const hook = 18;
  const w = wobble;

  return [
    `M ${x} ${w(top)}`,
    `C ${w(x - hook * 0.3)} ${w(top + 0.3)}, ${w(x - hook * 0.7)} ${w(top - 0.2)}, ${w(x - hook)} ${w(top + 0.4)}`,
    `M ${w(x - 1)} ${w(top + 2)}`,
    `C ${w(x - 1.8)} ${w(top + (bottom - top) * 0.2)}, ${w(x - 0.5)} ${w(top + (bottom - top) * 0.5)}, ${w(x - 1)} ${w(bottom - 2)}`,
    `M ${w(x - hook)} ${w(bottom - 0.4)}`,
    `C ${w(x - hook * 0.7)} ${w(bottom + 0.2)}, ${w(x - hook * 0.3)} ${w(bottom - 0.3)}, ${x} ${w(bottom)}`,
  ].join(' ');
}

function horizontalBracket(width: number): string {
  const wd = safeSize(width, 100);
  const left = 4;
  const right = wd - 4;
  const y = 12;
  const hook = 14;
  const w = wobble;

  return [
    `M ${w(left)} ${w(y)}`,
    `C ${w(left - 0.3)} ${w(y - hook * 0.3)}, ${w(left + 0.2)} ${w(y - hook * 0.7)}, ${w(left - 0.4)} ${w(y - hook)}`,
    `M ${w(left + 2)} ${w(y - 1)}`,
    `C ${w(left + (right - left) * 0.2)} ${w(y - 1.8)}, ${w(left + (right - left) * 0.5)} ${w(y - 0.5)}, ${w(right - 2)} ${w(y - 1)}`,
    `M ${w(right + 0.4)} ${w(y - hook)}`,
    `C ${w(right - 0.2)} ${w(y - hook * 0.7)}, ${w(right + 0.3)} ${w(y - hook * 0.3)}, ${right} ${w(y)}`,
  ].join(' ');
}

function readConfig(element: HTMLElement): AnnotationConfig {
  const { dataset } = element;
  return {
    commentMaxWidth: Number(dataset.commentMaxWidth),
    mobileBreakpoint: Number(dataset.mobileBreakpoint),
    horizontalSpacing: Number(dataset.horizontalSpacing),
    disableAnimation: dataset.disableAnimation === 'true',
  };
}

/** Draws a bracket beside (or, on narrow screens, under) a piece of text. */
class Annotation {
  private readonly config: AnnotationConfig;
  private readonly text: HTMLElement;
  private readonly svg: SVGElement;
  private readonly path: SVGPathElement;
  private readonly comment: HTMLElement | null;
  private readonly observer: ResizeObserver;
  private frame = 0;

  constructor(private readonly element: HTMLElement) {
    this.config = readConfig(element);
    this.text = element.querySelector<HTMLElement>(
      '.annotation-text',
    ) as HTMLElement;
    this.svg = element.querySelector<SVGElement>(
      '.annotation-bracket',
    ) as SVGElement;
    this.path = element.querySelector<SVGPathElement>(
      '.annotation-path',
    ) as SVGPathElement;
    this.comment = element.querySelector<HTMLElement>('.annotation-comment');

    this.layout();
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(element);
    this.observer.observe(document.body);
  }

  destroy(): void {
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
  }

  private useMobileLayout(textRight: number): boolean {
    if (window.innerWidth <= this.config.mobileBreakpoint) return true;
    if (!this.comment) return false;

    const needed = BRACKET_WIDTH + COMMENT_GAP + this.config.commentMaxWidth;
    const available =
      window.innerWidth - (textRight + this.config.horizontalSpacing);
    return available < needed;
  }

  private layout(): void {
    const rect = this.text.getBoundingClientRect();
    const mobile = this.useMobileLayout(rect.right);
    this.element.classList.toggle('mobile-layout', mobile);

    if (mobile) {
      const width = Math.max(rect.width + 8, rect.width * 1.1);
      this.svg.setAttribute('viewBox', `0 0 ${width} 28`);
      this.path.setAttribute('d', horizontalBracket(width));
    } else {
      const height = rect.height + 32;
      this.svg.setAttribute('viewBox', `-14 0 58 ${height + 4}`);
      this.path.setAttribute('d', verticalBracket(height));
      this.flipComment();
    }

    this.draw(mobile);
  }

  private flipComment(): void {
    if (!this.comment) return;
    const overflows =
      this.comment.getBoundingClientRect().right > window.innerWidth - 16;
    this.comment.classList.toggle('flip-left', overflows);
  }

  private draw(mobile: boolean): void {
    if (
      this.config.disableAnimation ||
      window.matchMedia(REDUCED_MOTION).matches
    ) {
      return;
    }

    const length = this.path.getTotalLength();
    if (length <= 0) return;

    const style = this.path.style;
    style.animation = '';
    style.strokeDasharray = `${length}`;
    style.strokeDashoffset = `${length}`;
    style.setProperty('--path-length', `${length}`);

    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      const duration = Math.max(300, length * (mobile ? 8 : 12));
      style.animation = `drawBracket ${duration}ms ease-out forwards`;
    });
  }
}

let annotations: Annotation[] = [];

/** Binds every annotation on each page load of the ClientRouter. */
export function mountAnnotations(): void {
  document.addEventListener('astro:page-load', () => {
    for (const a of annotations) a.destroy();
    annotations = Array.from(
      document.querySelectorAll<HTMLElement>('[data-annotation]'),
    ).map((element) => new Annotation(element));
  });

  document.addEventListener('astro:before-preparation', () => {
    for (const a of annotations) a.destroy();
    annotations = [];
  });
}
