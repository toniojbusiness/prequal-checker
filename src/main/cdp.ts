import type { WebContents } from "electron";

const POLL_MS = 250;

/**
 * Drives a WebContents through the in-process DevTools protocol, so no
 * remote-debugging port is ever opened. Input goes through real mouse and
 * keyboard events, which framework-controlled inputs (React etc.) accept.
 */
export class Cdp {
  constructor(
    private readonly contents: WebContents,
    private readonly signal: AbortSignal,
  ) {}

  attach(): void {
    if (!this.contents.debugger.isAttached()) this.contents.debugger.attach("1.3");
  }

  detach(): void {
    if (this.contents.debugger.isAttached()) this.contents.debugger.detach();
  }

  async goto(url: string): Promise<void> {
    this.signal.throwIfAborted();
    await this.contents.loadURL(url);
  }

  async evaluate<T>(expression: string): Promise<T> {
    this.signal.throwIfAborted();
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

  click(selector: string): Promise<void> {
    return this.clickNth(selector, 0);
  }

  /** Clicks the `index`th visible element matching `selector`. */
  async clickNth(selector: string, index: number): Promise<void> {
    await this.waitFor(selector);
    const point = await this.evaluate<{ x: number; y: number }>(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(el => el.getClientRects().length > 0)[${index}];
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"] as const) {
      await this.contents.debugger.sendCommand("Input.dispatchMouseEvent", {
        type,
        ...point,
        button: "left",
        buttons: type === "mousePressed" ? 1 : 0,
        clickCount: type === "mouseMoved" ? 0 : 1,
      });
    }
  }

  /**
   * Replaces the field's value with `text`, as if typed. `keyByKey` sends a
   * key press per character instead of inserting the text in one go.
   */
  async fill(selector: string, text: string, { blur = true, keyByKey = false } = {}): Promise<void> {
    await this.click(selector);
    await this.evaluate(`(() => { const el = ${visibleQuery(selector)}; el.select?.(); })()`);
    await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Backspace", windowsVirtualKeyCode: 8 });
    await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", windowsVirtualKeyCode: 8 });
    if (text && keyByKey) await this.typeKeys(text);
    else if (text) await this.contents.debugger.sendCommand("Input.insertText", { text });
    if (blur) await this.evaluate(`(() => { ${visibleQuery(selector)}.blur(); })()`);
  }

  private async typeKeys(text: string): Promise<void> {
    for (const char of text) {
      this.signal.throwIfAborted();
      await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyDown", key: char, text: char, unmodifiedText: char });
      await this.contents.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key: char });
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
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
      setter.call(el, option.value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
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

/** Page-side expression returning the first visible element matching `selector`, or null. */
function visibleQuery(selector: string): string {
  return `[...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.getClientRects().length > 0) ?? null`;
}
