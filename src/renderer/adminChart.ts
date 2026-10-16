type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * The Admin figure panels' parts (docs/ui-review.md, decision 27): a figure on its own, and a
 * column a day of one count, in the one data colour (styles.css' --chart-bar).
 */

/** A day ("2026-10-15", UTC) as the charts write it: "Oct 15". */
export const dayName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** A figure: what it is, its value, and a line under it. */
export function tile(h: H, label: string, value: string, detail: string): HTMLElement {
  return h("div", { className: "stat-tile" }, h("p", { className: "stat-label", textContent: label }), h("p", { className: "stat-value", textContent: value }), h("p", { className: "stat-detail", textContent: detail }));
}

/**
 * `title`'s count a day, a column each: the most and 0 on the axis, the first, middle and last days
 * under it, and each day's count (`unit`, one and many) on hover or focus, which is its name too.
 */
export function columns(h: H, title: string, days: readonly { day: string; count: number }[], unit: [string, string]): HTMLElement {
  const most = Math.max(1, ...days.map((day) => day.count));
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const tip = h("div", { className: "chart-tip", role: "status", hidden: true });
  const plot = h("div", { className: "columns-plot" });
  for (const day of days) {
    const words = `${dayName(day.day)}: ${day.count} ${day.count === 1 ? unit[0] : unit[1]}`;
    const bar = h("span", { className: "column-bar" });
    bar.style.height = day.count ? `${Math.max(3, (day.count / most) * 100)}%` : "0";
    const slot = h("span", { className: "column", tabIndex: 0, ariaLabel: words }, bar);
    const show = () => {
      tip.textContent = words;
      tip.hidden = false;
      const slotBox = slot.getBoundingClientRect();
      const plotBox = plot.getBoundingClientRect();
      // Kept inside the plot at either end.
      const half = tip.offsetWidth / 2;
      tip.style.left = `${Math.min(Math.max(slotBox.left - plotBox.left + slotBox.width / 2, half), plotBox.width - half)}px`;
      slot.classList.add("hovered");
    };
    const hide = () => {
      tip.hidden = true;
      slot.classList.remove("hovered");
    };
    slot.addEventListener("mouseenter", show);
    slot.addEventListener("focus", show);
    slot.addEventListener("mouseleave", hide);
    slot.addEventListener("blur", hide);
    plot.append(slot);
  }
  const marks = [days[0]?.day, days[Math.floor(days.length / 2)]?.day, days.at(-1)?.day];
  return h(
    "section",
    { className: "figure", ariaLabel: title },
    h("h3", { className: "admin-group" }, h("span", { textContent: title }), h("span", { className: "tab-count", textContent: `${total.toLocaleString("en-US")} in 30 days` })),
    h(
      "div",
      { className: "columns-chart" },
      h("div", { className: "columns-axis", ariaHidden: "true" }, h("span", { textContent: String(most) }), h("span", { textContent: "0" })),
      h("div", { className: "columns-area" }, plot, tip),
      h("div", { className: "columns-days", ariaHidden: "true" }, ...marks.map((day) => h("span", { textContent: day ? dayName(day) : "" }))),
    ),
  );
}
