import { DEEP, type Cdp } from "./cdp";
import { blockerLeft, blockerShowing, clearsItself } from "./adapters/guards";
import { clickLink } from "./adapters/kit/links";
import { clickButton, scanPage, waitForSettledPage } from "./adapters/stepFiller";

/**
 * One `--steps` step: click a link or a button by its text (a case-insensitive pattern), go to an
 * address, or go on inside the frame whose address matches (a case-insensitive pattern).
 */
export type ExploreStep =
  | { kind: "link" | "button"; text: RegExp; spec: string }
  | { kind: "goto"; url: string; spec: string }
  | { kind: "frame"; url: RegExp; spec: string };

/**
 * Reads `--steps`: steps separated by ";;", each "link:<pattern>", "button:<pattern>",
 * "goto:<url>" or "frame:<pattern>", e.g. "link:^sign in$;;button:^create an account$". There
 * is no step that types.
 */
export function parseSteps(spec: string): ExploreStep[] {
  return spec.split(";;").map((s) => s.trim()).filter(Boolean).map((step) => {
    const colon = step.indexOf(":");
    const kind = step.slice(0, colon);
    const arg = step.slice(colon + 1);
    if (colon > 0 && (kind === "link" || kind === "button")) return { kind, text: new RegExp(arg, "i"), spec: step };
    if (colon > 0 && kind === "goto") return { kind, url: arg, spec: step };
    if (colon > 0 && kind === "frame") return { kind, url: new RegExp(arg, "i"), spec: step };
    throw new Error(`--steps: "${step}" isn't link:<pattern>, button:<pattern>, goto:<url> or frame:<pattern>`);
  });
}

/** What one page showed, without any value: what an --explore dump holds per step. */
export interface ExplorePage {
  /** "start", or the step taken to reach the page. */
  step: string;
  /** Why the step failed; the page is then the one it failed on. */
  error?: string;
  url: string;
  title: string;
  /** What only a person can complete there ("a CAPTCHA"), or "". */
  blocker: string;
  /** The fields as the filler reads them (see PageField), less their values. */
  fields: Array<{
    control: string;
    inputType: string;
    label: string;
    question: string;
    name: string;
    haystack: string;
    required: boolean;
    combobox: boolean;
    custom: boolean;
    signIn: boolean;
    form: string;
    group: string;
    options?: string[];
  }>;
  buttons: Array<{ text: string; disabled: boolean; form: string }>;
  /** Visible links: their text and address, the query left out. */
  links: Array<{ text: string; href: string }>;
  /** Visible frames: their address, the query left out, and size. */
  frames: Array<{ src: string; size: string }>;
  /** The page's text (an open dialog's, if one shows), cut short. */
  text: string;
}

/** Page-side: visible links and frames, addresses without their queries, which can carry tokens. */
const LINKS_AND_FRAMES = `(() => {
  ${DEEP}
  // A bot check's page can patch getClientRects to return nothing (Cloudflare's, on Columbia's
  // and Sorel's), as guards.ts' probe finds for getBoundingClientRect.
  const shown = el => { try { return el.getClientRects()?.length > 0 && getComputedStyle(el).visibility !== "hidden"; } catch { return false; } };
  const address = raw => { try { const u = new URL(raw, location.href); return u.origin + u.pathname + (u.search ? "?..." : "") + u.hash; } catch { return String(raw || "").slice(0, 200); } };
  const seen = new Set();
  const links = [];
  for (const a of deepAll("a").filter(shown)) {
    const text = ((a.innerText || "").trim() || a.getAttribute("aria-label") || a.title || "").trim().replace(/\\s+/g, " ").slice(0, 100);
    const href = a.hasAttribute("href") ? address(a.getAttribute("href")).slice(0, 200) : "";
    const key = text + " " + href;
    if ((text || href) && !seen.has(key) && links.length < 300) { seen.add(key); links.push({ text, href }); }
  }
  const frames = deepAll("iframe").filter(shown).map(f => { const r = f.getBoundingClientRect(); return { src: address(f.src || "about:blank").slice(0, 200), size: Math.round(r.width) + "x" + Math.round(r.height) }; });
  return { title: document.title, links, frames };
})()`;

/** Reads the page as it is now, every string through `redact`. Never reads a field's value. */
export async function describePage(cdp: Cdp, step: string, redact: (s: string) => string): Promise<ExplorePage> {
  const scan = await scanPage(cdp);
  const { title, links, frames } = await cdp.evaluate<{ title: string; links: ExplorePage["links"]; frames: ExplorePage["frames"] }>(LINKS_AND_FRAMES);
  return {
    step,
    url: redact(scan.url),
    title: redact(title),
    blocker: await blockerShowing(cdp),
    fields: scan.fields.map((f) => ({
      control: f.control,
      inputType: f.inputType,
      label: redact(f.label),
      question: redact(f.question),
      name: f.name,
      haystack: redact(f.haystack),
      required: f.required,
      combobox: f.combobox,
      custom: f.custom,
      signIn: f.signIn,
      form: f.form,
      group: f.group,
      options: f.control === "select" ? f.options.map((o) => redact(o.text)) : undefined,
    })),
    buttons: scan.buttons.map((b) => ({ text: redact(b.text), disabled: b.disabled, form: b.form })),
    links: links.map((l) => ({ text: redact(l.text), href: redact(l.href) })),
    frames: frames.map((f) => ({ src: redact(f.src), size: f.size })),
    text: redact(scan.text.replace(/\s+/g, " ").trim().slice(0, 2000)),
  };
}

const aborted = (err: unknown) => err instanceof DOMException && err.name === "AbortError";
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Waits for a page to finish rendering after it loads or a step acts on it. A page being replaced
 * (a bot check's reload) can fail a read meanwhile; that page is read again afterwards.
 */
async function settle(cdp: Cdp): Promise<void> {
  await cdp.sleep(2000);
  try {
    await waitForSettledPage(cdp, null, 10_000);
  } catch (err) {
    if (aborted(err)) throw err;
    await cdp.sleep(1000);
  }
}

/**
 * Reads the page as describePage does, once more after it settles if the first read fails. A page
 * that can't be read is reported as such, its address only, and the run goes on to the next step.
 */
async function readPage(cdp: Cdp, step: string, redact: (s: string) => string): Promise<ExplorePage> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await describePage(cdp, step, redact);
    } catch (err) {
      if (aborted(err)) throw err;
      if (attempt === 0) {
        await settle(cdp);
        continue;
      }
      const url = redact(cdp.url().replace(/[?#].*$/, ""));
      return { step, error: `couldn't read the page: ${redact(messageOf(err))}`, url, title: "", blocker: "", fields: [], buttons: [], links: [], frames: [], text: "" };
    }
  }
}

/**
 * Gives a bot check that can clear itself its time, as a run does (guards.ts' blockerLeft, which
 * can load a Cloudflare page again once), so the page read is the one a run would see. A page
 * that can't be probed is read as it is.
 */
async function letBotCheckClear(cdp: Cdp, log: (line: string) => void): Promise<void> {
  try {
    if (!clearsItself(await blockerShowing(cdp))) return;
    await blockerLeft(cdp, [], log);
  } catch (err) {
    if (aborted(err)) throw err;
  }
  // What it cleared into, or loaded again, renders like any page.
  await settle(cdp);
}

/**
 * Opens `startUrl`, then takes each step, reporting every page to `onPage` as it is read: the
 * start page and the page after each step. After a frame step, the pages read and the links and
 * buttons clicked are the frame's (one within `allowed`, whatever its origin), until a goto step
 * opens a page again. A step that fails, or whose page can't be read, is
 * reported with the page it failed on, and the next step is tried. A page that shows a bot check
 * even after it has had its time to clear ends the walk: no step can be taken on it. Returns why
 * it ended early, if it did. Only loads pages and clicks links and buttons: it never types into or
 * fills a field. `allowed` tells whether a goto step's address may be opened.
 */
export async function explore(
  cdp: Cdp,
  startUrl: string,
  steps: ExploreStep[],
  { redact, allowed, onPage, log }: { redact: (s: string) => string; allowed: (url: string) => boolean; onPage: (page: ExplorePage) => void; log: (line: string) => void },
): Promise<string | undefined> {
  const stopped = (page: ExplorePage, left: number) =>
    page.blocker && left ? `the page shows ${page.blocker}, so the ${left === 1 ? "last step wasn't" : `last ${left} steps weren't`} taken` : undefined;
  await cdp.goto(startUrl);
  await settle(cdp);
  await letBotCheckClear(cdp, log);
  const start = await readPage(cdp, "start", redact);
  onPage(start);
  let why = stopped(start, steps.length);
  if (why) return why;
  /** Where the steps act: the page, or the frame a frame step went into. */
  let here = cdp;
  for (const [i, step] of steps.entries()) {
    let error: string | undefined;
    try {
      if (step.kind === "goto") {
        if (!allowed(step.url)) throw new Error(`${step.url} is outside the site's allowed domains (pass --domains)`);
        here = cdp;
        await cdp.goto(step.url);
      } else if (step.kind === "frame") {
        here = cdp.inFrame(step.url);
        await here.evaluate("1");
      } else if (step.kind === "link") await clickLink(here, step.text);
      else await clickButton(here, step.text);
    } catch (err) {
      if (aborted(err)) throw err;
      error = messageOf(err);
    }
    await settle(here);
    await letBotCheckClear(here, log);
    const page = await readPage(here, step.spec, redact);
    const errors = [error && redact(error), page.error].filter(Boolean);
    onPage({ ...page, ...(errors.length ? { error: errors.join("; ") } : {}) });
    why = stopped(page, steps.length - i - 1);
    if (why) return why;
  }
  return undefined;
}
