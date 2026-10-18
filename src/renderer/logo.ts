const SVG = "http://www.w3.org/2000/svg";

/** OneProfile's mark: a profile's card, filled in. The sign-in screen's (gate.ts) and the Keychain screen's (keychain.ts). */
export function logo(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("gate-logo");
  const parts: Array<[string, Record<string, string>]> = [
    ["rect", { x: "0", y: "0", width: "48", height: "48", rx: "12", class: "gate-logo-tile" }],
    ["circle", { cx: "18", cy: "20", r: "5", class: "gate-logo-mark" }],
    ["path", { d: "M10 34c1.2-5 4.4-7.5 8-7.5s6.8 2.5 8 7.5", class: "gate-logo-line" }],
    ["path", { d: "M29 18h10M29 24h10M29 30h6", class: "gate-logo-line" }],
  ];
  for (const [tag, attributes] of parts) {
    const el = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    svg.append(el);
  }
  return svg;
}
