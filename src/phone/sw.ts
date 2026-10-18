/**
 * The phone app's service worker (docs/aws-architecture.md, "The phone companion, as built"): it
 * shows the one notification the app gets, that a YOLO run finished, which the computer pushed
 * (src/main/phone/webPush.ts), its words encrypted for this browser alone; a tap on it opens the
 * app. It keeps the app's own files too, so the app opens with no connection and says so. Nothing
 * of the account is in it.
 */

/** The parts of the service worker's scope used here (the DOM's types, which the app is checked with, don't have them). */
interface Scope {
  registration: { showNotification(title: string, options: { body?: string; tag?: string; icon?: string; badge?: string; data?: unknown }): Promise<void> };
  clients: { matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<Array<{ url: string; focus(): Promise<unknown> }>>; openWindow(url: string): Promise<unknown>; claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: "install" | "activate", listener: (event: { waitUntil(p: Promise<unknown>): void }) => void): void;
  addEventListener(type: "push", listener: (event: { waitUntil(p: Promise<unknown>): void; data: { json(): unknown } | null }) => void): void;
  addEventListener(type: "notificationclick", listener: (event: { waitUntil(p: Promise<unknown>): void; notification: { close(): void } }) => void): void;
  addEventListener(type: "fetch", listener: (event: { request: Request; respondWith(r: Promise<Response>): void }) => void): void;
}

const sw = globalThis as unknown as Scope;
/** The app's files and their version, put in by scripts/phone-app.mjs. */
declare const __PHONE_FILES__: string[];
declare const __PHONE_VERSION__: string;

const CACHE = `oneprofile-phone-${__PHONE_VERSION__}`;

sw.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(__PHONE_FILES__)).then(() => sw.skipWaiting()));
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("oneprofile-phone-") && key !== CACHE).map((key) => caches.delete(key)))).then(() => sw.clients.claim()));
});

// The app's own files: the network first, so a new version shows at once, the copy kept where there's none.
sw.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin || !url.pathname.includes("/phone/")) return;
  event.respondWith(
    fetch(event.request).catch(async () => (await caches.match(event.request, { ignoreSearch: true })) ?? (await caches.match("./")) ?? Response.error()),
  );
});

sw.addEventListener("push", (event) => {
  let message: { title?: unknown; body?: unknown; tag?: unknown } = {};
  try {
    message = (event.data?.json() ?? {}) as typeof message;
  } catch {
    // Not one the computer sent: shown as a plain one, as a push must show something.
  }
  const title = typeof message.title === "string" ? message.title.slice(0, 80) : "OneProfile";
  const body = typeof message.body === "string" ? message.body.slice(0, 300) : "Open OneProfile to see your computer's runs.";
  event.waitUntil(sw.registration.showNotification(title, { body, tag: typeof message.tag === "string" ? message.tag : "oneprofile", icon: "icon-192.png", badge: "icon-192.png" }));
});

sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    sw.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const app = open.find((client) => client.url.includes("/phone/"));
      return app ? app.focus() : sw.clients.openWindow("./");
    }),
  );
});
