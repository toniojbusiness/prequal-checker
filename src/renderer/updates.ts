import { t, localize } from "../shared/i18n";
import type { Api, UpdateView } from "../shared/types";

/**
 * The banner at the top of the sidebar while a new version of the app is there (src/main/updates.ts):
 * downloaded and ready, with "Restart to update", which waits while a run goes on; or, where the
 * app can't install it itself (the Windows zip, a Mac's copy run from its disk image), available,
 * with its download and, on a Mac, a line saying why. "Later" hides it until the app's next start;
 * nothing shows while the app is up to date, checking, or downloading.
 */
export function initUpdates(api: Api, banner: HTMLElement, options: { cleanError(err: unknown): string; log(message: string, failed?: boolean): void }): void {
  const text = banner.querySelector<HTMLElement>(".update-text")!;
  const reason = banner.querySelector<HTMLElement>(".update-reason")!;
  const act = banner.querySelector<HTMLButtonElement>(".update-act")!;
  const later = banner.querySelector<HTMLButtonElement>(".update-later")!;
  let view: UpdateView = { state: "none" };
  /** The version "Later" was chosen for: its banner stays hidden until a newer one. */
  let dismissed: string | null = null;

  const render = () => {
    const shown = (view.state === "ready" || view.state === "available") && view.version !== dismissed;
    banner.hidden = !shown;
    reason.hidden = !(view.state === "available" && view.reason);
    reason.textContent = view.state === "available" ? localize(view.reason ?? "") : "";
    if (view.state === "ready") {
      text.textContent = view.busy ? t("OneProfile {version} is ready. It can restart to install it once the run going on ends.", { version: view.version }) : t("OneProfile {version} is ready to install.", { version: view.version });
      act.textContent = t("Restart to update");
      act.disabled = view.busy;
      act.title = view.busy ? t("Waits for the run going on to end") : t("Closes OneProfile, installs the update and opens it again");
    } else if (view.state === "available") {
      text.textContent = t("A new version is available: OneProfile {version}.", { version: view.version });
      act.textContent = t("Download");
      act.disabled = false;
      act.title = t("Opens the download in your browser");
    }
  };

  act.addEventListener("click", () => {
    if (view.state === "available") api.downloadUpdate();
    else if (view.state === "ready") {
      act.disabled = true;
      api.installUpdate().then(
        (restarting) => {
          if (!restarting) render();
        },
        (err) => {
          options.log(t("The update couldn't be installed: {problem}", { problem: options.cleanError(err) }), true);
          render();
        },
      );
    }
  });
  later.addEventListener("click", () => {
    if (view.state === "ready" || view.state === "available") dismissed = view.version;
    render();
  });
  api.onUpdate((next) => {
    view = next;
    render();
  });
  void api.getUpdate().then(
    (next) => {
      view = next;
      render();
    },
    () => undefined,
  );
}
