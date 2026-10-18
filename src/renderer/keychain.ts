import type { KeychainApi, KeychainView } from "../shared/types";
import { logo } from "./logo";

declare global {
  interface Window {
    keychain: KeychainApi;
  }
}

/**
 * The Keychain screen (src/main/keychainScreen.ts), as the sign-in screen looks: what macOS will
 * ask, before it asks (Continue); after a Deny, the steps to let OneProfile Keychain read the key
 * (Try again asks again, no restart needed); or what else stopped it.
 */

const keychain = window.keychain;
const screen = document.getElementById("keychain")!;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {}, ...children: Array<Node | string>): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

const text = (line: string) => h("p", { className: "gate-text", textContent: line });
const name = (what: string) => h("strong", { textContent: what });
const steps = (...items: Array<Array<Node | string>>) => h("ol", { className: "keychain-steps" }, ...items.map((parts, i) => h("li", { className: "keychain-step" }, h("span", { className: "keychain-mark", textContent: String(i + 1), ariaHidden: "true" }), h("div", {}, ...parts))));

let view: KeychainView | null = null;
/** The step a wait for macOS shows: the one it was asked from (its steps stay up). */
let before: Exclude<KeychainView["step"], "asking"> = "ask";
let problem: string | null = null;

function ask(): void {
  problem = null;
  keychain.ask().then(show, (err) => {
    problem = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(err);
    render();
  });
}

function show(next: KeychainView): void {
  view = next;
  if (next.step !== "asking") before = next.step;
  render();
}

function panel({ step, item, helper, folder, detail }: KeychainView): Node[] {
  const waiting = step === "asking";
  const shown = waiting ? before : step;
  const go = h("button", { className: "primary gate-submit", type: "button", textContent: waiting ? "Waiting for macOS…" : shown === "ask" ? "Continue" : "Try again", disabled: waiting });
  go.addEventListener("click", ask);
  const access = h("button", { className: "secondary gate-submit", type: "button", textContent: "Open Keychain Access" });
  access.addEventListener("click", () => void keychain.openKeychainAccess());
  const error = problem ?? (shown === "problem" ? detail : null);
  const said = error ? [h("div", { className: "form-error", role: "alert", textContent: error })] : [];
  const status = waiting ? [h("p", { className: "gate-text keychain-status", role: "status", textContent: "Answer the macOS window. Can't see it? It may be behind this one." })] : [];

  if (shown === "ask") {
    return [
      h("h2", { className: "gate-title", textContent: "Let OneProfile open your saved data" }),
      text("Your profiles and sign-in are encrypted with a key kept in this Mac's keychain. This version of OneProfile reads the key in a new way, so macOS asks once more whether it may."),
      steps(
        ["Click ", name("Continue"), ". macOS asks whether ", name(helper), " may use ", name(item), " in your keychain."],
        ["Enter the password you use to log in to this Mac, then choose ", name("Always Allow"), "."],
      ),
      text("Choose Always Allow, not Allow: then OneProfile's updates open without asking again."),
      ...said,
      go,
      ...status,
    ];
  }
  const actions = h("div", { className: "keychain-actions" }, go, access);
  if (shown === "problem") return [h("h2", { className: "gate-title", textContent: "OneProfile can't open your saved data" }), ...said, actions, ...status];
  return [
    h("h2", { className: "gate-title", textContent: "OneProfile can't open your saved data yet" }),
    text(`macOS didn't let ${helper} read the key to your profiles and sign-in.`),
    steps(
      ["Click ", name("Try again"), ". When macOS asks, enter the password you use to log in to this Mac, then choose ", name("Always Allow"), "."],
      [
        "If macOS doesn't ask: open Keychain Access, search for ",
        name("Safe Storage"),
        " and double-click ",
        name(item),
        ". Under ",
        name("Access Control"),
        ", click +, press Command-Shift-G, enter this folder, choose ",
        name(helper),
        " and click Add. Then click Save Changes, enter your Mac password, and click Try again here.",
        h("code", { className: "keychain-folder", textContent: folder }),
      ],
      ["Never delete ", name(item), ": it holds the key to your saved profiles, which can't be opened without it."],
    ),
    ...said,
    actions,
    ...status,
  ];
}

function render(): void {
  if (!view) return;
  screen.replaceChildren(
    h("div", { className: "gate-card keychain-card" }, h("header", { className: "gate-brand" }, logo(), h("h1", { className: "gate-name", textContent: "OneProfile" })), h("section", { className: "gate-panel", ariaLabel: "Your keychain" }, ...panel(view))),
  );
  screen.querySelector<HTMLButtonElement>(".primary:not(:disabled)")?.focus();
}

keychain.onView(show);
void keychain.view().then(show);
