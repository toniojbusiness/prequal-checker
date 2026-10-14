import type { WebContents, WebFrameMain } from "electron";

const POLL_MS = 250;

/**
 * What a page fetches that it may need before its form is drawn and works: its scripts, and its
 * own requests for data (a form drawn from what an API answers). Not its images, fonts or frames.
 */
const NEEDED = new Set(["Script", "XHR", "Fetch"]);

/**
 * A script or request (NEEDED) the page has been fetching this long is taken as one that won't
 * come: a fraud check's or a tracker's tag that never answers (what held the page load for a
 * minute on 14% of sign-ups) doesn't hold the page back.
 */
const STUCK_MS = 5000;

/** How the network events the run reads are turned on (Network.enable), the same for every reader. */
export const NETWORK_ENABLE = { maxTotalBufferSize: 10_000_000 };


/**
 * Drives a WebContents through the in-process DevTools protocol, so no
 * remote-debugging port is ever opened. Input goes through real mouse and
 * keyboard events, which framework-controlled inputs (React etc.) accept.
 */
export class Cdp {
  /** How long a page may take to load before the run gives up on it (see loadWithin). */
  static loadMs = 90_000;

  constructor(
    private readonly contents: WebContents,
    private readonly signal: AbortSignal,
    /**
     * Which addresses the site may use. A frame the run works in (inFrame) must be at one of them:
     * the run never reads or types into a frame from elsewhere.
     */
    private readonly allowed: (url: string) => boolean = () => true,
    /** When set, page scripts run in the first iframe whose URL matches. */
    private readonly frameUrl: RegExp | null = null,
  ) {}

  /**
   * The same page, but working inside an iframe, for sites that host their form in one: the
   * first frame whose address matches `url` and is among the site's allowed domains. It may be
   * from another origin than the page (Disney's MyDisney frame); keyboard and mouse input still
   * go to the whole page, at the frame's place in it.
   */
  inFrame(url: RegExp): Cdp {
    return new Cdp(this.contents, this.signal, this.allowed, url);
  }

  attach(): void {
    if (!this.contents.debugger.isAttached()) this.contents.debugger.attach("1.3");
  }

  detach(): void {
    if (this.contents.debugger.isAttached()) this.contents.debugger.detach();
  }

  /**
   * Opens `url`, and returns once its page is ready to use (PAGE_READY, twice in a row, its
   * scripts and data in): not at its load event, which one sub-resource that never answers holds
   * back for a minute or more. A page that draws nothing to use is waited on to its load event, or
   * to Cdp.loadMs (see loadWithin).
   */
  async goto(url: string, retry = true): Promise<void> {
    this.signal.throwIfAborted();
    const page = await this.watchLoad();
    try {
      await this.loadWithin(url, page);
    } catch (err) {
      const code = (err as { code?: string }).code;
      // A connection the site drops gets one more try, as a reload would (Gap's start page,
      // now and then, behind its bot management).
      if (!this.signal.aborted && retry && (code === "ERR_CONNECTION_RESET" || code === "ERR_CONNECTION_CLOSED")) {
        page.stop();
        await this.sleep(2000);
        return this.goto(url, false);
      }
      // A sign-in redirect the page replaces with its own navigation aborts the first load
      // (Target's account page, now and then, as it hops through gsp.target.com). The page
      // that took over is the one to use, once it has loaded or is ready.
      // Electron can give the abort as its number alone: "(-3) loading ..." (Grailed's, Hyatt's).
      const aborted = code === "ERR_ABORTED" || (err as { errno?: number }).errno === -3 || /^\(-3\) loading/.test(String((err as Error).message));
      if (this.signal.aborted || !aborted) throw err;
      const deadline = Date.now() + 15_000;
      while (this.contents.isLoading() && !(await page.check()) && Date.now() < deadline) await this.sleep(POLL_MS);
      // Unless what took over is the page before, outside this site: the last site's bot check
      // reloading itself aborted this load (Timberland's, as Tire Rack's opened), and it is still
      // showing. One more try; a second gives up rather than read that page as this site's.
      const shown = this.contents.getURL();
      if (!this.allowed(shown)) {
        page.stop();
        if (retry) return this.goto(url, false);
        throw new Error(`The site didn't open: the panel still shows ${new URL(shown).hostname}`);
      }
    } finally {
      page.stop();
    }
  }

  /**
   * Loads `url`, until its page is ready (`page`) or loaded, giving up after Cdp.loadMs: a site
   * that never answers (Oceania's, once, its page still the last site's after nine minutes) is
   * stopped, and the run told so, rather than waited on until its time limit.
   */
  private async loadWithin(url: string, page: LoadWatch): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(`The site didn't load in ${Cdp.loadMs / 1000} s`), { code: "LOAD_TIMEOUT" })), Cdp.loadMs);
    });
    try {
      const load = this.contents.loadURL(url);
      // Stopped once it is late, or left to finish once the page is ready, the load can reject
      // too, with no one waiting on it.
      load.catch(() => {});
      await Promise.race([load, page.ready(), late]);
    } catch (err) {
      if ((err as { code?: string }).code !== "LOAD_TIMEOUT") throw err;
      this.contents.stop();
      // A page drawn in full but for something it fetches that never finishes (World Market's
      // sign-in page) is used as it shows: only a page with nothing on it didn't load.
      if (this.allowed(this.contents.getURL()) && (await this.drawn())) return;
      throw err;
    } finally {
      clearTimeout(timer);
      page.stop();
    }
  }

  /**
   * Starts watching a load about to begin: which scripts and requests (NEEDED) the page is still
   * fetching. `check` reads the page once and says whether it has been ready (PAGE_READY, nothing
   * NEEDED on its way but stuck ones) for two reads in a row; `ready` resolves once it is. Until
   * the new page shows, a read waits for it: the page before is never read for it.
   */
  private async watchLoad(): Promise<LoadWatch> {
    const contents = this.contents;
    /** What the page fetches that is NEEDED and on its way, by request, with when each was asked for. */
    const fetching = new Map<string, number>();
    let stopped = false;
    let readyReads = 0;
    const onMessage = (_event: unknown, method: string, params: Record<string, any>) => {
      if (method === "Network.requestWillBeSent" && NEEDED.has(params.type)) fetching.set(params.requestId, Date.now());
      else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") fetching.delete(params.requestId);
    };
    contents.debugger.on("message", onMessage);
    // A window that has shown no page yet tells nothing of its network until it has one: an
    // empty page first, so its first site's scripts are counted too (a hidden lane's first).
    if (!contents.getURL()) await contents.loadURL("about:blank").catch(() => {});
    await Promise.race([contents.debugger.sendCommand("Network.enable", NETWORK_ENABLE).catch(() => {}), this.sleep(2000)]);
    const check = async (): Promise<boolean> => {
      const now = Date.now();
      const ready = [...fetching.values()].every((at) => now - at >= STUCK_MS) && (await this.pageSays(PAGE_READY));
      readyReads = ready ? readyReads + 1 : 0;
      return readyReads >= 2;
    };
    return {
      check,
      ready: async () => {
        while (!stopped) {
          if (await check()) return;
          await this.sleep(POLL_MS);
        }
        // Stopped: what ends the wait is whatever else it raced.
        await new Promise<never>(() => {});
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        contents.debugger.removeListener("message", onMessage);
      },
    };
  }

  /** Whether the page-side expression `expression` is true in the page's own document, false if it can't be read. */
  private async pageSays(expression: string): Promise<boolean> {
    try {
      const result = await this.contents.debugger.sendCommand("Runtime.evaluate", { expression, returnByValue: true });
      return result.result?.value === true;
    } catch {
      return false;
    }
  }

  /** Whether the page shows a document of its own, read and drawn, with words on it. */
  private drawn(): Promise<boolean> {
    return this.pageSays(`document.readyState !== "loading" && (document.body?.innerText ?? "").trim().length > 100`);
  }

  async evaluate<T>(expression: string): Promise<T> {
    this.signal.throwIfAborted();
    if (this.frameUrl) return this.evaluateInFrame<T>(await this.frame(), expression);
    const result = await this.contents.debugger.sendCommand("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`Page script failed: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
    }
    return result.result.value as T;
  }

  /**
   * Waits for the iframe to load; sites often add it a moment after the page. A matching frame
   * outside the site's allowed domains is never used.
   */
  private async frame(timeoutMs = 15_000): Promise<WebFrameMain> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const main = this.contents.mainFrame;
      const matching = main.framesInSubtree.filter((f) => f !== main && this.frameUrl!.test(f.url));
      const frame = matching.find((f) => this.allowed(f.url));
      if (frame) return frame;
      if (matching.length) throw new Error(`The site's form frame (${new URL(matching[0]!.url).hostname}) is outside its allowed domains`);
      if (Date.now() > deadline) throw new Error(`Timed out waiting for the site's form frame (${this.frameUrl!.source})`);
      await this.sleep(POLL_MS);
    }
  }

  private async evaluateInFrame<T>(frame: WebFrameMain, expression: string): Promise<T> {
    // Catch in the page: errors crossing executeJavaScript lose their message.
    const result = (await frame.executeJavaScript(
      `(async () => { try { return { value: await (${expression}) }; } catch (e) { return { error: String(e && e.stack || e) }; } })()`,
    )) as { value?: T; error?: string };
    if (result.error !== undefined) throw new Error(`Page script failed: ${result.error}`);
    return result.value as T;
  }

  /** Polls `predicate` (a page-side JS expression) until it is truthy. */
  async waitUntil(predicate: string, timeoutMs = 20_000, what = predicate): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!(await this.evaluate<boolean>(`!!(${predicate})`))) {
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
      await this.sleep(POLL_MS);
    }
  }

  waitFor(selector: string, timeoutMs?: number): Promise<void> {
    return this.waitUntil(`${visibleQuery(selector)}`, timeoutMs, `"${selector}"`);
  }

  exists(selector: string): Promise<boolean> {
    return this.evaluate<boolean>(`!!${visibleQuery(selector)}`);
  }

  click(selector: string, timeoutMs?: number): Promise<void> {
    return this.clickNth(selector, 0, timeoutMs);
  }

  /** Clicks the `index`th visible element matching `selector`. */
  async clickNth(selector: string, index: number, timeoutMs?: number): Promise<void> {
    await this.waitFor(selector, timeoutMs);
    // Click only once the element's centre is on screen, not covered, and staying put. Scroll
    // instantly (smooth-scrolling pages would still be moving when we measure), and only when
    // the element isn't right under its centre point already: a scroll can move things a frame
    // later (Carvana's floating address list repositions itself, so every press missed it).
    // Inside a cross-origin frame the page side can't tell whether the page shows it: `scroll`
    // scrolls it into view anyway, once placing it found it off the page.
    const locate = (scroll: boolean) => `(async () => {
      ${DEEP}
      const el = deepAll(${JSON.stringify(selector)}).filter(el => el.getClientRects().length > 0)[${index}];
      if (!el) return null;
      const measure = () => {
        const r = el.getBoundingClientRect();
        const y = r.top + r.height / 2;
        const label = el.id && el.getRootNode().querySelector('label[for="' + CSS.escape(el.id) + '"]');
        // Exactly on it: not merely on something that contains it, which is also what shows
        // where a scrolling box clips it (Carvana's Next, below the dialog's visible part).
        // A checkbox or radio drawn by a sibling laid over the see-through input (Duluth Trading's
        // marketing box: an svg tick over it): a click there lands on the box, so it counts, where
        // that sibling is the input's own size.
        const drawnOver = (top) => {
          if (!el.matches("input[type=checkbox], input[type=radio]") || !el.parentElement) return false;
          const sibling = [...el.parentElement.children].find(c => c !== el && c.contains(top));
          if (!sibling) return false;
          const p = sibling.getBoundingClientRect(), own = el.getBoundingClientRect();
          return p.width * p.height <= 4 * Math.max(1, own.width * own.height);
        };
        const exactAt = (top) => !!top && (deepContains(el, top) || (label && deepContains(label, top)) || top.closest("label")?.control === el || drawnOver(top));
        // The centre, unless a link other than the element sits there (Zumiez's terms checkbox
        // spans its whole label, whose "Terms and Conditions" link is at the centre) or the
        // element doesn't (Rockler's two-line offers label leaves its centre to the row around
        // it). Then a point near the left edge, where a box's tick usually is.
        const linkAt = (px, py) => { const a = deepFromPoint(px, py)?.closest("a[href]"); return !!a && a !== el && !deepContains(a, el); };
        const centre = r.left + r.width / 2, edge = r.left + Math.min(8, r.width / 4);
        const x = !linkAt(edge, y) && (linkAt(centre, y) || (!exactAt(deepFromPoint(centre, y)) && exactAt(deepFromPoint(edge, y)))) ? edge : centre;
        const onScreen = x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight;
        const top = onScreen ? deepFromPoint(x, y) : null;
        let exact = exactAt(top);
        let hit = exact || (!!top && deepContains(top, el));
        // Inside an iframe: mouse events take page coordinates, and the point must be on screen
        // and uncovered in every enclosing document too. A cross-origin parent hides where the
        // frame sits: the rest of the way is taken from outside (Cdp.placeInPage).
        const up = ${CLIMB}(x, y);
        // What is there instead, by tag, id and class only, for saying what covers it.
        const cover = !onScreen ? "off screen" : !top ? "nothing" : [top.tagName.toLowerCase(), top.id && "#" + top.id, typeof top.className === "string" && top.className.trim() && "." + top.className.trim().split(/\\s+/).slice(0, 2).join(".")].filter(Boolean).join("").slice(0, 80);
        return { ...up, hit: hit && up.visible, exact: exact && up.visible, cover };
      };
      if (${scroll} || !measure().exact) el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const first = measure();
      // Two frames, or a moment when frames don't run (hidden windows).
      await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); setTimeout(done, 100); });
      const point = measure();
      return { ...point, still: point.x === first.x && point.y === first.y };
    })()`;
    const deadline = Date.now() + 3000;
    let scrolled = false;
    const place = async (): Promise<(Climbed & { hit: boolean; exact: boolean; still: boolean }) | null> => {
      const found = await this.evaluate<(Climbed & { hit: boolean; exact: boolean; still: boolean }) | null>(locate(false));
      const placed = found && (await this.placeInPage(found));
      if (!placed || placed.exact || !found.outer || scrolled) return placed;
      scrolled = true;
      const again = await this.evaluate<(Climbed & { hit: boolean; exact: boolean; still: boolean }) | null>(locate(true));
      return again && this.placeInPage(again);
    };
    let point = await place();
    while (point && !(point.hit && point.still) && Date.now() < deadline) {
      await this.sleep(150);
      point = await place();
    }
    if (!point) throw new Error(`Nothing to click for ${selector}`);
    if (!point.hit) throw new Error(`Couldn't click ${selector}: it is off screen or covered by something else (${(point as { cover?: string }).cover || "in a frame"})`);
    await this.clickAt(point.x, point.y);
  }

  /**
   * A mouse click at a point of the page, in its coordinates: for a control inside a frame the
   * run can't read, at the place its site always draws it (SecuredVisit's lightbox's close).
   */
  async clickAt(x: number, y: number): Promise<void> {
    this.signal.throwIfAborted();
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"] as const) {
      await this.contents.debugger.sendCommand("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        buttons: type === "mousePressed" ? 1 : 0,
        clickCount: type === "mouseMoved" ? 0 : 1,
      });
    }
  }

  /**
   * Carries a point measured inside a frame (see CLIMB) the rest of the way into the page's
   * coordinates, across the cross-origin parents the page side couldn't see past. Each parent
   * finds the frame's element among its own by the child's place in `window.frames`, which a
   * cross-origin window may read; the point must be uncovered there too.
   */
  private async placeInPage<T extends Climbed & { hit: boolean; exact: boolean }>(point: T): Promise<T> {
    if (!point.outer) return point;
    let frame: WebFrameMain | null = await this.frame();
    let { x, y, hit, exact, levels } = point;
    for (;;) {
      for (let i = 0; i < levels && frame; i++) frame = frame.parent;
      const parent: WebFrameMain | null | undefined = frame?.parent;
      if (!frame || !parent) throw new Error("Couldn't find where the form's frame sits on the page");
      const index = await this.evaluateInFrame<number>(frame, `[...Array(parent.frames.length).keys()].find(i => parent.frames[i] === window) ?? -1`);
      const up = await this.evaluateInFrame<Climbed | null>(parent, `(() => {
        ${DEEP}
        const child = window.frames[${index}];
        const el = deepAll("iframe, frame").find(f => f.contentWindow === child);
        if (!el) return null;
        const fr = el.getBoundingClientRect();
        const px = ${x} + fr.left + el.clientLeft, py = ${y} + fr.top + el.clientTop;
        const visible = px >= 0 && py >= 0 && px <= innerWidth && py <= innerHeight && deepFromPoint(px, py) === el;
        const up = ${CLIMB}(px, py);
        return { ...up, visible: visible && up.visible };
      })()`);
      if (!up) throw new Error("Couldn't find where the form's frame sits on the page");
      ({ x, y, levels } = up);
      hit &&= up.visible;
      exact &&= up.visible;
      frame = parent;
      if (!up.outer) return { ...point, x, y, hit, exact, outer: false };
    }
  }

  /** Clicks the box `selector` to give it the keyboard focus, and says whether it holds it, or what does. */
  private async focusBox(selector: string): Promise<{ focused: boolean; holder: string }> {
    try {
      await this.click(selector);
    } catch (err) {
      // Something (often another field's suggestion list) covers the box: focus it directly.
      if (!(err instanceof Error && /off screen or covered/.test(err.message))) throw err;
      await this.evaluate(`(() => { const el = ${visibleQuery(selector)}; el.scrollIntoView({ block: "center", behavior: "instant" }); el.focus(); })()`);
    }
    // Keys go to whatever has the focus: a pop-up that takes it back as the box gets it (Attentive's
    // text-offers frame, over Bergdorf Goodman's form) would get what is typed, profile values
    // included. Only a box that holds the focus is typed into.
    return this.evaluate<{ focused: boolean; holder: string }>(`(() => {
      ${DEEP}
      const el = deepAll(${JSON.stringify(selector)}).find(el => el.getClientRects().length > 0);
      const active = deepActive();
      el?.select?.();
      // What holds the focus instead, by its tag, id and class only.
      const holder = active ? [active.tagName.toLowerCase(), active.id && "#" + active.id, typeof active.className === "string" && active.className && "." + active.className.trim().split(/\\s+/).slice(0, 2).join(".")].filter(Boolean).join("").slice(0, 80) : "nothing";
      return { focused: !!el && !!active && deepContains(el, active), holder };
    })()`);
  }

  /**
   * Replaces the field's value with `text`, as if typed. `keyByKey` sends a
   * key press per character instead of inserting the text in one go, `keyDelayMs` apart.
   */
  async fill(selector: string, text: string, { blur = true, keyByKey = false, keyDelayMs = 0 } = {}): Promise<void> {
    let focus = await this.focusBox(selector);
    // Nothing took the focus but the page itself, as a page still finishing its form does (Levi's
    // sign-up, whose box loses the focus as it is clicked): the box is clicked once more, a moment later.
    if (!focus.focused && /^(body|html|nothing)\b/.test(focus.holder)) {
      await this.sleep(1000);
      focus = await this.focusBox(selector);
    }
    if (!focus.focused) throw new Error(`Couldn't type into ${selector}: something else on the page has the keyboard focus (${focus.holder})`);
    await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Backspace", windowsVirtualKeyCode: 8 });
    await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", windowsVirtualKeyCode: 8 });
    if (keyDelayMs) await this.sleep(keyDelayMs);
    if (text && keyByKey) await this.typeKeys(text, keyDelayMs);
    else if (text) {
      await this.contents.debugger.sendCommand("Input.insertText", { text });
      // Typing ends with a key let go: some pages read the box only then (American Airlines'
      // date of birth, kept in its form's state from keyup alone).
      const last = text.slice(-1);
      await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key: last, ...keyCodes(last) });
    }
    if (blur) await this.evaluate(`(() => { ${visibleQuery(selector)}.blur(); })()`);
  }

  /**
   * Types `text` key by key into whatever has focus, without clearing it first, `delayMs` apart
   * for a box that drops keys typed too fast.
   */
  async typeKeys(text: string, delayMs = 0): Promise<void> {
    for (const char of text) {
      this.signal.throwIfAborted();
      // With the key's code and number as a keyboard gives them, for pages that read a key by its
      // keyCode (one-digit code boxes that keep only keys 0 to 9 by number, Kroger's).
      const codes = keyCodes(char);
      await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyDown", key: char, text: char, unmodifiedText: char, ...codes });
      await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key: char, ...codes });
      if (delayMs) await this.sleep(delayMs);
    }
  }

  /** Presses a non-character key (e.g. "ArrowDown", "Enter") on whatever has focus. */
  async press(key: keyof typeof KEY_CODES): Promise<void> {
    this.signal.throwIfAborted();
    const windowsVirtualKeyCode = KEY_CODES[key];
    await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode });
    await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode });
  }

  /**
   * Presses Enter on whatever has focus as a keyboard sends it, its carriage return included, so
   * a box in a form sends the form, as a person's Enter does (press("Enter") sends the key alone,
   * which no form takes for a submit).
   */
  async pressEnter(): Promise<void> {
    this.signal.throwIfAborted();
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: KEY_CODES.Enter };
    await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r", unmodifiedText: "\r" });
    await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  }

  /**
   * Presses Enter to choose a highlighted option, with the page's form submission blocked
   * meanwhile: in a field that doesn't handle Enter itself, it would submit the form.
   */
  async pressEnterSafely(): Promise<void> {
    await this.evaluate(`(() => {
      window.__pqBlockSubmit = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
      document.addEventListener("submit", window.__pqBlockSubmit, true);
    })()`);
    try {
      await this.press("Enter");
      await this.sleep(300);
    } finally {
      await this.evaluate(`document.removeEventListener("submit", window.__pqBlockSubmit, true)`);
    }
  }

  /** Picks a native <select> option by value or visible label (case-insensitive). */
  async select(selector: string, valueOrLabel: string): Promise<void> {
    await this.waitFor(selector);
    const ok = await this.evaluate<boolean>(`(() => {
      const el = ${visibleQuery(selector)};
      const want = ${JSON.stringify(valueOrLabel.toLowerCase())};
      const option = [...el.options].find(o => o.value.toLowerCase() === want || o.text.trim().toLowerCase() === want);
      if (!option) return false;
      // Focused and left again, as a person picking does: some sites take the choice only when
      // the dropdown is left (Royal Caribbean's birthday month and day).
      el.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
      setter.call(el, option.value);
      // Composed, as a person's pick is: a dropdown inside a web component tells its host too
      // (American Airlines' adc-select, whose page keeps the choice from the host's input event).
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.blur();
      return true;
    })()`);
    if (!ok) throw new Error(`No option "${valueOrLabel}" in ${selector}`);
  }

  pageText(): Promise<string> {
    return this.evaluate<string>("document.body ? document.body.innerText : ''");
  }

  url(): string {
    return this.contents.getURL();
  }

  /** Whether the page is still loading: its load event hasn't come, or it is on its way to another. */
  loading(): boolean {
    return this.contents.isLoading();
  }

  async screenshot(): Promise<Buffer> {
    return (await this.contents.capturePage()).toPNG();
  }

  sleep(ms: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      this.signal.addEventListener("abort", () => { clearTimeout(timer); reject(this.signal.reason); }, { once: true });
    });
  }
}

/** A load Cdp.goto watches (see watchLoad). */
interface LoadWatch {
  check(): Promise<boolean>;
  ready(): Promise<void>;
  stop(): void;
}

/**
 * Runs the page-side expression `script` in the page's own document at once, even while the page
 * is still loading, for a read made without the run's Cdp (a run parked or stopped has aborted
 * it): `otherwise` if it fails, or hasn't answered in `ms`. WebContents.executeJavaScript would
 * wait for the page's load to finish, which a page held back by one sub-resource never does.
 */
export async function readPage<T>(contents: WebContents, script: string, ms: number, otherwise: T): Promise<T> {
  if (contents.isDestroyed()) return otherwise;
  let timer: NodeJS.Timeout | undefined;
  try {
    const read = contents.mainFrame.executeJavaScript(script) as Promise<T>;
    return await Promise.race([read, new Promise<T>((resolve) => (timer = setTimeout(() => resolve(otherwise), ms)))]);
  } catch {
    return otherwise;
  } finally {
    clearTimeout(timer);
  }
}

const KEY_CODES = { Backspace: 8, Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35 } as const;

/** A letter's or digit's key code and number, as a US keyboard sends them; none for other characters. */
function keyCodes(char: string): { code?: string; windowsVirtualKeyCode?: number; nativeVirtualKeyCode?: number } {
  if (/^[0-9]$/.test(char)) return { code: `Digit${char}`, windowsVirtualKeyCode: char.charCodeAt(0), nativeVirtualKeyCode: char.charCodeAt(0) };
  if (/^[a-z]$/i.test(char)) {
    const upper = char.toUpperCase();
    return { code: `Key${upper}`, windowsVirtualKeyCode: upper.charCodeAt(0), nativeVirtualKeyCode: upper.charCodeAt(0) };
  }
  return {};
}

/**
 * Page-side helpers (statements, for the start of a script's body) that also see inside
 * open shadow roots, where web-component forms (Chase's design system) keep their inputs,
 * labels and buttons:
 * - deepAll(selector, root?): matches in tree order, each shadow root's right after its host
 * - deepOne(selector): the first match, or null
 * - byId(el, id): the element with that id in el's own tree (document or shadow root)
 * - deepContains(a, b): whether b is a or inside it, across shadow boundaries
 * - deepFromPoint(x, y): the innermost element at a point, not the shadow host
 * - deepActive(): the focused element, inside shadow roots too
 */
export const DEEP = `
  const deepAll = (selector, root = document) => {
    const out = [];
    const visit = (r) => {
      const all = r.querySelectorAll("*");
      if (![...all].some(el => el.shadowRoot)) { out.push(...r.querySelectorAll(selector)); return; }
      for (const el of all) {
        if (el.matches(selector)) out.push(el);
        if (el.shadowRoot) visit(el.shadowRoot);
      }
    };
    visit(root);
    return out;
  };
  const deepOne = (selector) => deepAll(selector)[0] ?? null;
  const byId = (el, id) => (id && ((el && el.getRootNode().getElementById?.(id)) || document.getElementById(id))) || null;
  const deepContains = (a, b) => { for (let n = b; n; n = n.parentNode || n.host) if (n === a) return true; return false; };
  const deepFromPoint = (x, y) => {
    let top = document.elementFromPoint(x, y);
    while (top && top.shadowRoot) {
      const inner = top.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === top) break;
      top = inner;
    }
    return top;
  };
  const deepActive = () => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; };
`;

/**
 * Page-side: whether the page is ready to use, though it may still be loading: its document read
 * and its scripts run (DOMContentLoaded over), and a field or button drawn on it.
 */
const PAGE_READY = `(() => {
  ${DEEP}
  const nav = performance.getEntriesByType("navigation")[0];
  if (nav ? !(nav.domContentLoadedEventEnd > 0) : document.readyState !== "complete") return false;
  return deepAll("input:not([type=hidden]), select, textarea, button").some(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
})()`;

/**
 * A point inside a frame, as far up into the enclosing documents' coordinates as the page side
 * can carry it: `levels` same-origin parents up, `outer` when a cross-origin parent stopped it
 * there. `visible` says whether the point is on screen and uncovered in every document passed.
 */
interface Climbed {
  x: number;
  y: number;
  visible: boolean;
  levels: number;
  outer: boolean;
}

/**
 * Page-side function (x, y) => Climbed, for a point in the current document's viewport: adds
 * each enclosing same-origin frame's offset, checking the frame isn't covered at that point.
 */
const CLIMB = `((x, y) => {
  let px = x, py = y, w = window, visible = true, levels = 0;
  // A cross-origin parent leaves frameElement null.
  for (; w !== w.top && w.frameElement; w = w.parent, levels++) {
    const frame = w.frameElement, fr = frame.getBoundingClientRect();
    px += fr.left + frame.clientLeft;
    py += fr.top + frame.clientTop;
    const outer = w.parent;
    visible = visible && px >= 0 && py >= 0 && px <= outer.innerWidth && py <= outer.innerHeight && outer.document.elementFromPoint(px, py) === frame;
  }
  return { x: px, y: py, visible, levels, outer: w !== w.top };
})`;

/** Page-side expression returning the first visible element matching `selector`, or null. */
function visibleQuery(selector: string): string {
  return `(() => { ${DEEP} return deepAll(${JSON.stringify(selector)}).find(el => el.getClientRects().length > 0) ?? null; })()`;
}
