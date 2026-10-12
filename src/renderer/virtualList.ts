/**
 * A list that makes elements only for the items in view, so a thousand and more rows scroll and
 * filter as fast as ten: `list` (a <ul>) is as tall as every item together, inside `scroller`, and
 * only the items in view, a few either side and the one with focus are in it, each placed at its
 * offset. Items have fixed heights (`height`), so offsets are known without measuring.
 *
 * The keyboard is the list's: one Tab stop (the last item focused, or the first), the arrows,
 * Page Up and Down, Home and End move focus item by item, scrolling it into view.
 */
export interface VirtualListOptions<T> {
  scroller: HTMLElement;
  list: HTMLElement;
  /** An item's key, unique in the list: its element is kept by it. */
  key(item: T): string;
  height(item: T): number;
  /** The item's element, made or updated: called for each item each time it's in view. */
  render(item: T): HTMLElement;
  /** A key pressed on a focused item that the list doesn't move focus with. */
  onKey?(item: T, event: KeyboardEvent): void;
  /** Up from the first item, or Escape: back to what is above the list (its filter). */
  onExit?(): void;
}

export interface VirtualList<T> {
  /** Shows these items, keeping the scroll position and, where it's still listed, the focused item. */
  setItems(items: T[]): void;
  items(): readonly T[];
  /** Scrolls the item with this key into view and focuses it; false where it isn't listed. */
  focusKey(key: string): boolean;
  focusFirst(): boolean;
  /** Scrolls the item with this key into view, without focus. */
  reveal(key: string): void;
  /** The elements in the list now: those in view, and the focused one. */
  rendered(): HTMLElement[];
}

/** Items made beyond each edge of the view, so a quick scroll never shows a gap. */
const OVERSCAN = 8;

export function initVirtualList<T>(options: VirtualListOptions<T>): VirtualList<T> {
  const { scroller, list } = options;
  let items: T[] = [];
  /** Each item's top, and the list's height last. */
  let tops: number[] = [0];
  const keyAt = new Map<string, number>();
  /** The item the list's Tab stop is on: the last one focused. */
  let current: string | null = null;
  let frame = 0;

  function layout(): void {
    tops = new Array(items.length + 1);
    keyAt.clear();
    let top = 0;
    items.forEach((item, i) => {
      tops[i] = top;
      top += options.height(item);
      keyAt.set(options.key(item), i);
    });
    tops[items.length] = top;
    list.style.height = `${top}px`;
  }

  /** The first item whose bottom is below `y`. */
  function indexAt(y: number): number {
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tops[mid + 1]! <= y) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function focusedKey(): string | null {
    const el = document.activeElement as HTMLElement | null;
    return el && list.contains(el) ? (el.closest<HTMLElement>("[data-key]")?.dataset.key ?? null) : null;
  }

  function draw(): void {
    frame = 0;
    const view = scroller.clientHeight || 600;
    const first = Math.max(0, indexAt(scroller.scrollTop) - OVERSCAN);
    const last = Math.min(items.length - 1, indexAt(scroller.scrollTop + view) + OVERSCAN);
    const wanted = new Set<number>();
    for (let i = first; i <= last; i++) wanted.add(i);
    // The focused item stays, wherever it is, so the keyboard never loses its place.
    const focused = focusedKey();
    if (focused !== null && keyAt.has(focused)) wanted.add(keyAt.get(focused)!);
    const stop = current !== null && keyAt.has(current) ? keyAt.get(current)! : 0;
    const keep = new Set<Element>();
    for (const i of [...wanted].sort((a, b) => a - b)) {
      const item = items[i]!;
      const el = options.render(item);
      el.dataset.key = options.key(item);
      el.style.top = `${tops[i]}px`;
      el.style.height = `${options.height(item)}px`;
      el.classList.toggle("first", i === 0);
      el.tabIndex = i === stop ? 0 : -1;
      keep.add(el);
      if (el.parentElement !== list) list.append(el);
    }
    for (const child of [...list.children]) if (!keep.has(child)) child.remove();
  }

  function schedule(): void {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function scrollTo(i: number): void {
    const top = tops[i]!;
    const bottom = tops[i + 1]!;
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (bottom > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = bottom - scroller.clientHeight;
  }

  function focusAt(i: number): boolean {
    const item = items[Math.max(0, Math.min(i, items.length - 1))];
    if (!item) return false;
    const key = options.key(item);
    current = key;
    scrollTo(keyAt.get(key)!);
    draw();
    list.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
    return true;
  }

  scroller.addEventListener("scroll", schedule, { passive: true });
  new ResizeObserver(schedule).observe(scroller);
  list.addEventListener("focusin", (event) => {
    const key = (event.target as HTMLElement).closest<HTMLElement>("[data-key]")?.dataset.key;
    if (key) current = key;
  });
  list.addEventListener("keydown", (event) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>("[data-key]");
    const at = el ? keyAt.get(el.dataset.key!) : undefined;
    if (at === undefined || event.target !== el) return;
    const page = Math.max(1, Math.floor(scroller.clientHeight / options.height(items[at]!)) - 1);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + page, PageUp: at - page, Home: 0, End: items.length - 1 }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      if (to < 0) options.onExit?.();
      else focusAt(to);
    } else if (event.key === "Escape") {
      options.onExit?.();
    } else {
      options.onKey?.(items[at]!, event);
    }
  });

  return {
    setItems(next) {
      const focused = focusedKey();
      const focusedAt = focused !== null ? (keyAt.get(focused) ?? -1) : -1;
      items = next;
      layout();
      draw();
      // A focused item no longer listed hands focus to the one now in its place.
      if (focused !== null && !keyAt.has(focused)) {
        if (items.length) focusAt(Math.min(focusedAt, items.length - 1));
        else options.onExit?.();
      }
    },
    items: () => items,
    focusKey: (key) => keyAt.has(key) && focusAt(keyAt.get(key)!),
    focusFirst: () => focusAt(0),
    reveal(key) {
      if (!keyAt.has(key)) return;
      scrollTo(keyAt.get(key)!);
      draw();
    },
    rendered: () => [...list.children] as HTMLElement[],
  };
}
