import { BrowserWindow, type WebContents } from "electron";
import type { Adapter } from "./adapters/types";
import { blockedNavigation } from "./siteReplies";

/**
 * Where a run loads its site: the site panel, or in a YOLO run of several sites at once, a hidden
 * window beside it. Every lane of a run is in the same browser storage, the profile's.
 */
export interface Lane {
  /** The page the run drives. */
  readonly contents: WebContents;
  /** The site panel, which the user sees. */
  readonly panel: boolean;
  /** Lets the page navigate within this site's domains only, from now on. */
  open(adapter: Pick<Adapter, "allowedDomains">): void;
}

/**
 * A hidden window for a parallel YOLO run's sites, in browser storage `partition` (the profile's,
 * the panel's own), at the panel's size so pages lay out as they do there. As guarded as the
 * panel: no permissions, no pop-ups, no "Leave site?", and no page outside the site it is open
 * on (`allowed`); `opened` is told each site it opens. Closed with its `parent`, or by `close`.
 */
export function hiddenLane(options: {
  partition: string;
  parent?: BrowserWindow;
  width: number;
  height: number;
  allowed(adapter: Pick<Adapter, "allowedDomains">, url: string): boolean;
  opened?(contents: WebContents, adapter: Pick<Adapter, "allowedDomains">): void;
}): Lane & { close(): void } {
  const win = new BrowserWindow({
    show: false,
    width: options.width,
    height: options.height,
    ...(options.parent ? { parent: options.parent } : {}),
    // Timers and frames run as in a window that shows: a hidden one is otherwise slowed down.
    webPreferences: { partition: options.partition, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const contents = win.webContents;
  let site: Pick<Adapter, "allowedDomains"> | null = null;
  contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const guard = (event: { preventDefault(): void }, url: string) => {
    if (!site || !options.allowed(site, url)) {
      event.preventDefault();
      console.warn(blockedNavigation(url));
    }
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  contents.on("will-prevent-unload", (event) => event.preventDefault());
  return {
    contents,
    panel: false,
    open: (adapter) => {
      site = adapter;
      options.opened?.(contents, adapter);
    },
    close: () => {
      if (!win.isDestroyed()) win.destroy();
    },
  };
}
