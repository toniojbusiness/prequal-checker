import { t } from "../shared/i18n";
import type { Api, NoticeView } from "../shared/types";

/** Where the dismissed notice is kept, so it stays hidden from one start to the next. */
export const DISMISSED_KEY = "oneprofile.dismissedNotice";

/** What a dismissal is kept as: the notice exactly, so a changed one shows again. */
export function noticeKey(view: NonNullable<NoticeView>): string {
  return JSON.stringify([view.text, view.url]);
}

/**
 * The owner's notice across the top of the window, over the sign-in screen as over the app
 * (src/main/notice.ts): its text, as text only, opening its link in the browser when clicked;
 * Dismiss hides it until its text or link changes. Its height is --notice-height, which the
 * screens laid over the window start below.
 */
export function initNotice(api: Api, bar: HTMLElement, storage: Storage, resized: () => void): void {
  const text = bar.querySelector<HTMLElement>(".notice-text")!;
  const link = bar.querySelector<HTMLButtonElement>(".notice-link")!;
  const dismiss = bar.querySelector<HTMLButtonElement>(".notice-dismiss")!;
  let view: NoticeView = null;

  const dismissed = (): string | null => {
    try {
      return storage.getItem(DISMISSED_KEY);
    } catch {
      return null;
    }
  };

  const render = () => {
    bar.hidden = !view || dismissed() === noticeKey(view);
    if (view) {
      link.hidden = !view.url;
      text.hidden = !!view.url;
      (view.url ? link : text).textContent = view.text;
      link.title = view.url ? t("Opens {url} in your browser", { url: view.url }) : "";
    }
  };

  link.addEventListener("click", () => api.openNotice());
  dismiss.addEventListener("click", () => {
    if (!view) return;
    try {
      storage.setItem(DISMISSED_KEY, noticeKey(view));
    } catch {
      // Not kept: it hides until the app's next start.
    }
    bar.hidden = true;
  });
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--notice-height", `${bar.offsetHeight}px`);
    resized();
  }).observe(bar);
  api.onNotice((next) => {
    view = next;
    render();
  });
  void api.getNotice().then(
    (next) => {
      view = next;
      render();
    },
    () => undefined,
  );
}
