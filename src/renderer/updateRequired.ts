import { t, localize } from "../shared/i18n";
import type { Api, UpdateRequiredView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** What the line under Update now says at each step of an update installed in place. */
const STEPS: Record<Exclude<Extract<UpdateRequiredView, { required: true }>["step"], "idle" | "failed">, string> = {
  downloading: t("Downloading the update…"),
  waiting: t("Downloaded. OneProfile restarts to install it once the site running ends."),
  restarting: t("Restarting to install the update…"),
};

/**
 * The Update required screen (src/main/api/updateGate.ts), over the whole window, the sign-in
 * screen and the in-use screen too, while the backend no longer serves this version: one sentence,
 * **Update now** (where the app installs its updates, it downloads and installs the update, and
 * restarts; where it can't, as a Mac's copy run from its disk image, it opens the download, with a
 * line saying why), the environment's installer as a fallback link, and Report a problem
 * (`report`), whose dialog opens over it. A modal dialog, in the top layer: nothing behind it takes a click, a key or focus, and
 * Escape doesn't close it.
 */
export function initUpdateRequired(api: Api, h: H, screen: HTMLDialogElement, cleanError: (err: unknown) => string, report: (from: HTMLElement) => void = () => undefined): void {
  let view: UpdateRequiredView = { required: false };
  /** Update now's download opened in the browser (a Mac's), or why Update now failed. */
  let opened = false;
  let problem: string | null = null;

  const go = h("button", { className: "primary", type: "button", textContent: t("Update now") });
  const line = h("p", { className: "session-text update-step", role: "status" });
  const error = h("div", { className: "form-error", role: "alert", hidden: true });
  const installer = h("a", { className: "link update-installer", href: "#", textContent: t("Download the installer") });
  const kicker = h("p", { className: "session-kicker" });
  const help = h("button", { className: "link update-report", type: "button", textContent: t("Report a problem") });
  help.addEventListener("click", () => report(help));
  screen.replaceChildren(
    h(
      "div",
      { className: "session-dialog update-dialog" },
      kicker,
      h("h2", { className: "session-title", textContent: t("Update required") }),
      h("p", { className: "session-text", textContent: t("An update is required to keep using OneProfile.") }),
      error,
      h("div", { className: "account-actions" }, go),
      line,
      installer,
      help,
    ),
  );

  function render(): void {
    if (!view.required) {
      if (screen.open) screen.close();
      return;
    }
    if (!screen.open) screen.showModal();
    kicker.textContent = view.minimumVersion ? `OneProfile ${view.version} · ${t("{version} or later required", { version: view.minimumVersion })}` : `OneProfile ${view.version}`;
    const step = view.installs ? view.step : "idle";
    const busy = step === "downloading" || step === "waiting" || step === "restarting";
    go.disabled = busy;
    go.textContent = busy ? (step === "restarting" ? t("Restarting…") : step === "waiting" ? t("Waiting for the run…") : t("Downloading…")) : t("Update now");
    go.title = view.installs ? t("Downloads the update, installs it and opens OneProfile again") : t("Opens the new version's download in your browser");
    const failed = step === "failed" ? t("The update couldn't be downloaded. Try again, or download the installer below.") : problem;
    error.hidden = !failed;
    error.textContent = failed ?? "";
    const said = busy ? STEPS[step as keyof typeof STEPS] : opened ? t("The download opened in your browser: open it to install the new version.") : !view.installs ? localize(view.reason ?? "") : "";
    line.hidden = !said;
    line.textContent = said;
    installer.hidden = !view.download;
    if (view.download) installer.href = view.download;
  }

  go.addEventListener("click", () => {
    if (!view.required) return;
    problem = null;
    go.disabled = true;
    api.updateNow().then(
      () => {
        if (view.required && !view.installs) opened = true;
        render();
      },
      (err) => {
        problem = cleanError(err);
        render();
      },
    );
  });
  // Never closed but by an update the backend serves: Escape is ignored, and a close forced anyway (a second Escape) undone.
  screen.addEventListener("cancel", (event) => event.preventDefault());
  screen.addEventListener("close", () => {
    if (view.required) screen.showModal();
  });
  installer.addEventListener("click", (event) => {
    event.preventDefault();
    api.openInstaller();
  });

  const show = (next: UpdateRequiredView) => {
    view = next;
    render();
  };
  api.onUpdateRequired(show);
  void api.getUpdateRequired().then(show, () => undefined);
}
