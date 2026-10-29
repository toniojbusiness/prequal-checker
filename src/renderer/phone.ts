import { t, tf, formatDate, localize, tn } from "../shared/i18n";
import type { Api, PairedPhoneView, PhoneView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

const SVG = "http://www.w3.org/2000/svg";

/**
 * The Phone card: pair a phone (a code and the QR code of the phone app's address, for 10
 * minutes), see the phones paired with this computer, unpair one, and turn remote control on or
 * off. The main process does the pairing and listens for the phones (src/main/phone/remote.ts);
 * the card shows its view, as it changes. Hidden in a build with no backend.
 */
export function initPhone(api: Api, h: H, card: HTMLElement, options: { cleanError(err: unknown): string; log(message: string, failed?: boolean): void }): void {
  const $ = (id: string) => card.querySelector<HTMLElement>(`#${id}`)!;
  const body = $("phone-body");
  let view: PhoneView | null = null;
  /** The pair whose Unpair asks to be confirmed. */
  let confirming: string | null = null;
  let error: string | null = null;
  let busy = false;

  const act = (work: () => Promise<PhoneView>, done?: (next: PhoneView) => void) => {
    if (busy) return;
    busy = true;
    error = null;
    render();
    void work().then(
      (next) => {
        busy = false;
        done?.(next);
        show(next);
      },
      (err: unknown) => {
        busy = false;
        error = options.cleanError(err);
        render();
      },
    );
  };

  /** "Oct 18". */
  const dayOf = (iso: string) => formatDate(new Date(iso), { month: "short", day: "numeric" });

  /** "9:42": a pairing's time left. */
  const clockOf = (ms: number) => {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  };

  function qr(path: string, size: number): SVGSVGElement {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", t("QR code of the phone app's address, with the pairing code"));
    svg.classList.add("phone-qr");
    const back = document.createElementNS(SVG, "rect");
    for (const [name, value] of Object.entries({ width: String(size), height: String(size), fill: "#ffffff" })) back.setAttribute(name, value);
    const dark = document.createElementNS(SVG, "path");
    dark.setAttribute("d", path);
    dark.setAttribute("fill", "#000000");
    // Crisp modules at any size, with no seams between them.
    dark.setAttribute("shape-rendering", "crispEdges");
    svg.append(back, dark);
    return svg;
  }

  function pairingPart(): HTMLElement | null {
    const pairing = view?.pairing;
    if (!pairing) return null;
    const left = Date.parse(pairing.expiresAt) - Date.now();
    const host = pairing.url.replace(/^https:\/\//, "").replace(/#.*$/, "").replace(/\/$/, "");
    const status =
      pairing.phase === "waiting" ? t("Waiting for your phone. The code works for {time} more.", { time: clockOf(left) })
      : pairing.phase === "checking" ? t("Your phone answered. Checking its code…")
      : pairing.message ? localize(pairing.message) : "";
    const done = pairing.phase === "paired" || pairing.phase === "failed";
    return h(
      "div",
      { className: `banner phone-pairing${pairing.phase === "failed" ? " failed" : ""}` },
      ...(done
        ? []
        : [
            h("div", { className: "phone-pairing-code" }, qr(pairing.qr.path, pairing.qr.size), h("div", {}, h("p", { className: "phone-code-label", textContent: t("Pairing code") }), h("p", { className: "phone-code", textContent: pairing.code }))),
            h(
              "ol",
              { className: "phone-steps" },
              h("li", {}, ...tf<Node>("On your phone, scan the QR code with the camera, or open {address}.", { address: h("strong", { textContent: host }) })),
              h("li", { textContent: t("On an iPhone, tap Share, then Add to Home Screen, and open OneProfile from there (it can then tell you when a YOLO run finishes).") }),
              h("li", { textContent: t("Sign in with your OneProfile account, and enter the code if it asks.") }),
            ),
          ]),
      h("p", { className: `phone-pairing-status${pairing.phase === "failed" ? " failed" : ""}`, role: "status", textContent: status }),
      h(
        "div",
        { className: "banner-actions" },
        ...(pairing.phase === "failed" ? [h("button", { className: "secondary", type: "button", textContent: t("Close"), onclick: () => act(() => api.cancelPhonePairing()) }), h("button", { className: "primary", type: "button", textContent: t("Pair again"), onclick: () => act(() => api.pairPhone()) })]
          : pairing.phase === "paired" ? [h("button", { className: "primary", type: "button", textContent: t("Done"), onclick: () => act(() => api.cancelPhonePairing()) })]
          : [h("button", { className: "secondary", type: "button", textContent: t("Cancel"), disabled: busy, onclick: () => act(() => api.cancelPhonePairing()) })]),
      ),
    );
  }

  function phoneRow(pair: PairedPhoneView): HTMLElement {
    if (confirming === pair.pairId) {
      const keep = h("button", { className: "secondary", type: "button", textContent: t("Keep it"), onclick: () => {
        confirming = null;
        render();
      } });
      const go = h("button", { className: "secondary danger", type: "button", textContent: t("Unpair"), onclick: () => act(() => api.unpairPhone(pair.pairId), () => {
        confirming = null;
        options.log(t("{phone} was unpaired from this computer.", { phone: pair.label }));
      }) });
      return h("li", { className: "device-confirm", role: "group", ariaLabel: t("Unpair {phone}", { phone: pair.label }) }, h("p", { textContent: t("Unpair {phone}? It can't see or start runs here, nor tell you when one finishes, until it's paired again.", { phone: pair.label }) }), h("div", { className: "account-actions" }, keep, go));
    }
    const details = [t("Paired {day}", { day: dayOf(pair.pairedAt) }), pair.online ? t("Connected now") : t("Not open now"), ...(pair.notifications ? [t("Tells you when a YOLO run finishes")] : [])].join(" · ");
    return h(
      "li",
      { className: "phone-row" },
      h(
        "div",
        { className: "phone-row-text" },
        h("p", { className: "phone-name" }, h("span", { className: `phone-dot${pair.online ? " online" : ""}`, title: pair.online ? t("OneProfile is open on it now") : t("OneProfile isn't open on it now") }), pair.label),
        h("p", { className: "phone-details", textContent: details }),
      ),
      h("button", { className: "link danger", type: "button", textContent: t("Unpair"), title: t("Unpairs {phone}: it can't see or start runs here until it's paired again", { phone: pair.label }), onclick: () => {
        confirming = pair.pairId;
        render();
      } }),
    );
  }

  function render(): void {
    card.hidden = !view || view.state === "unavailable";
    if (!view || card.hidden) return;
    const pill = $("phone-state");
    const online = view.pairs.filter((p) => p.online).length;
    pill.hidden = view.state !== "ready" || !view.pairs.length;
    // Green as the account's "Signed in", where a phone is connected now.
    pill.className = `pill phone-state${online ? " submitted" : ""}`;
    pill.textContent = online ? t("Connected") : view.remote ? t("{count} paired", { count: view.pairs.length }) : t("Remote off");
    const pair = $("phone-pair") as HTMLButtonElement;
    pair.hidden = view.state !== "ready" || !!view.pairing;
    pair.disabled = busy || view.pairs.length >= view.max;
    pair.title = view.pairs.length >= view.max ? tn(view.max, "This computer has {n} phone paired: unpair it to pair another", "This computer has {n} phones paired: unpair one to pair another") : t("Shows a code and a QR code to pair your phone");
    if (view.state === "signed-out") {
      body.replaceChildren(h("p", { className: "phone-intro", textContent: t("Sign in to pair your phone.") }));
      return;
    }
    const parts: Array<HTMLElement | null> = [];
    if (!view.pairs.length && !view.pairing) {
      parts.push(h("p", { className: "phone-intro", textContent: t("Watch and start runs from your phone, type a code a site emailed you, and see your results, while this computer does the work. Your profiles stay here: the phone never gets them.") }));
    }
    parts.push(pairingPart());
    if (view.pairs.length) {
      parts.push(h("ul", { className: "phone-list" }, ...view.pairs.map(phoneRow)));
      const remote = h("input", { type: "checkbox", checked: view.remote, disabled: busy });
      remote.addEventListener("change", () => act(() => api.setRemoteControl(remote.checked), (next) => options.log(next.remote ? t("Remote control is on: your paired phones can start and stop runs.") : t("Remote control is off: your paired phones are told only that."))));
      parts.push(
        h("label", { className: "include-done phone-remote" }, remote, h("span", { textContent: t("Remote control") })),
        h("p", { className: "phone-remote-note", textContent: view.remote ? t("Paired phones can start and stop runs here, and answer what a run waits on.") : t("Off: paired phones see only that it's off, and can't start or stop anything.") }),
      );
    }
    if (view.problem) parts.push(h("p", { className: "phone-problem", role: "status", textContent: localize(view.problem) }));
    if (error) parts.push(h("div", { className: "form-error", role: "alert", textContent: error }));
    body.replaceChildren(...parts.filter((p): p is HTMLElement => !!p));
  }

  function show(next: PhoneView): void {
    const was = view?.pairing?.phase;
    view = next;
    if (next.pairing?.phase === "paired" && was !== "paired") options.log(next.pairing.message ?? t("Your phone is paired."));
    render();
  }

  $("phone-pair").addEventListener("click", () => act(() => api.pairPhone()));
  api.onPhone(show);
  void api.getPhone().then(show, (err) => options.log(options.cleanError(err), true));
  // The pairing code's time left counts down.
  setInterval(() => {
    if (view?.pairing?.phase === "waiting") render();
  }, 1000);
}
