import type { PlanView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** One area of the Admin view: its item in the nav, and its panel. */
export interface AdminPanel {
  /** Its key, for the nav item's data-panel. */
  id: string;
  title: string;
  /** Its panel, shown while its nav item is chosen. */
  el: HTMLElement;
  /** The nav item's count ("2"), or "" for none. */
  badge(): string;
  /** Its panel shows: what it lists is asked again, and the keyboard goes where the user starts. */
  opened(): void;
  /** Starts its invite with an account's email (the Customers panel's row actions), where it invites by email. */
  prefill?(email: string): void;
}

export interface AdminView {
  /** Whether the Admin view is open, in the overview's place. */
  isOpen(): boolean;
  /** Whether `plan` is the owner's: the Admin button shows for it alone, and the view closes for any other. */
  show(plan: PlanView | null): void;
  /** The Admin button's state (greyed out while a run holds the site panel) and the nav's counts. */
  render(): void;
  /** Shows the panel `id`, its invite started with `email` where given (prefill). */
  go(id: string, email?: string): void;
  /** Closes the view, where something else takes the stage (the Offers board). */
  close(): void;
}

/**
 * The owner's Admin view, in the stage in the overview's place: a nav with one item per area
 * (Overview, Runs, Site problems, Customers, Testers, Business, Promotions, Site requests, Reports) and the chosen area's panel beside it. The sidebar's Admin button
 * opens and closes it, and shows only while the backend says the account is the owner's, as the
 * panels' requests are the owner's alone; the backend refuses them for any other account, whatever
 * the view asks. Opening it hides a site's page that stays in the panel (Show page brings it back);
 * while a run holds the panel, the button waits for it to end.
 */
export function initAdmin(h: H, root: HTMLElement, button: HTMLButtonElement, panels: AdminPanel[], options: {
  /** Why the view can't open now (a run holds the site panel), or "". */
  why(): string;
  /** Hides the site's page the panel still shows, if any, so the stage is free. */
  freeStage(): void;
  /** The view opened or closed: the stage shows it or the overview. */
  changed(): void;
}): AdminView {
  const nav = root.querySelector<HTMLElement>("#admin-nav")!;
  let owner = false;
  let open = false;
  let current = panels[0]!.id;

  const items = panels.map((panel) => {
    const count = h("span", { className: "admin-nav-count" });
    const item = h("button", { className: "admin-nav-item", type: "button" }, h("span", { textContent: panel.title }), count);
    item.dataset.panel = panel.id;
    item.setAttribute("aria-controls", panel.el.id);
    item.addEventListener("click", () => choose(panel.id));
    nav.append(item);
    return { panel, item, count };
  });

  function choose(id: string): void {
    const changing = id !== current;
    current = id;
    render();
    if (changing) panels.find((p) => p.id === id)?.opened();
  }

  function setOpen(next: boolean): void {
    if (next === open) return;
    open = next;
    if (open) options.freeStage();
    render();
    options.changed();
    if (open) {
      panels.find((p) => p.id === current)?.opened();
    } else if (owner) button.focus();
  }

  function render(): void {
    button.hidden = !owner;
    const why = options.why();
    // Closing never waits; opening does while a run holds the site panel.
    button.disabled = !open && !!why;
    button.title = !open && why ? why : open ? "Back to the overview" : "Owner's tools: figures, runs, site problems, customers, testers, Business accounts, promo codes, site requests and reports";
    button.setAttribute("aria-pressed", String(open));
    for (const { panel, item, count } of items) {
      const chosen = panel.id === current;
      if (chosen) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
      panel.el.hidden = !chosen;
      const badge = panel.badge();
      count.textContent = badge;
      count.hidden = !badge;
    }
  }

  button.addEventListener("click", () => setOpen(!open));
  root.querySelector<HTMLButtonElement>("#admin-close")!.addEventListener("click", () => setOpen(false));
  // The nav as a list of tabs goes: Up and Down move between its items.
  nav.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const at = items.findIndex(({ item }) => item === document.activeElement);
    if (at === -1) return;
    event.preventDefault();
    const next = items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]!;
    next.item.focus();
    choose(next.panel.id);
  });
  render();

  return {
    isOpen: () => open,
    show(plan) {
      owner = plan?.role === "owner" && plan.allowed;
      if (!owner) setOpen(false);
      render();
    },
    render,
    go(id, email) {
      const panel = panels.find((p) => p.id === id);
      if (!panel) return;
      choose(id);
      items.find((entry) => entry.panel === panel)?.item.scrollIntoView({ block: "nearest" });
      if (email !== undefined) panel.prefill?.(email);
    },
    close: () => setOpen(false),
  };
}
