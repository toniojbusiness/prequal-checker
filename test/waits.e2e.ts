// The run's waits on a site, inside Electron, over local pages: a page is used once it is ready,
// not at a load event one sub-resource holds back; the wait after a create click ends once the
// site's answer is read; and a page still loading is read at once.
import { app, BrowserWindow, session } from "electron";
import assert from "node:assert/strict";
import { fillSteps, type StepRules } from "../src/main/adapters/stepFiller";
import type { AdapterContext } from "../src/main/adapters/types";
import { Cdp, readPage } from "../src/main/cdp";
import { watchReplies } from "../src/main/siteReplies";
import { testProfile } from "./profile";
import { keepInBackground } from "../src/main/background";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const results: Array<[string, string | null]> = [];
/** PQ_CHECK=<text>: runs only the checks whose name holds it. */
const only = process.env.PQ_CHECK;
async function check(name: string, body: () => Promise<void>): Promise<void> {
  if (only && !name.includes(only)) return;
  let error: string | null = null;
  try {
    await body();
  } catch (err) {
    error = err instanceof Error ? err.stack ?? err.message : String(err);
  }
  results.push([name, error]);
  console.log(`${error ? "FAIL" : "PASS"} ${name}${error ? `\n  ${error}` : ""}`);
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const page = (body: string) => new Response(`<!doctype html><title>Site</title>${body}`, { headers: { "content-type": "text/html; charset=utf-8" } });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** A request that never answers, as a fraud check's or tracker's tag can hold a page's load event for a minute. */
const never = () => new Promise<Response>(() => {});

/** The site's pages, by path; a path not here never answers. */
let routes: Record<string, () => Response | Promise<Response>> = {};

const FORM = `
  <h1>Create an account</h1>
  <form id="f" action="javascript:void(0)">
    <label for="fn">First name</label><input id="fn" name="firstName" required>
    <label for="em">Email address</label><input id="em" name="email" type="email" required>
    <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
    <button id="create">Create Account</button>
  </form>`;
/** FORM, with what its create button does once the form is sent. */
const formSending = (onSubmit: string) => `${FORM}<script>window.created = 0; f.addEventListener("submit", () => { window.created++; ${onSubmit} });</script>`;
const RULES: StepRules = { next: /(?!)/, submit: /^create account$/i, signUp: true };
/** A store's header, with its search box, which shows before the page's form does. */
const HEADER = `<header><input type="search" aria-label="Search" placeholder="Search"><button>Search</button></header>`;

app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  const partition = session.fromPartition("waits-e2e");
  partition.protocol.handle("https", async (request) => (routes[new URL(request.url).pathname] ?? never)());
  const win = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: partition } });
  const contents = win.webContents;
  const cdp = new Cdp(contents, new AbortController().signal);
  cdp.attach();
  const replies = watchReplies(contents);
  // A load event that never comes would hold a check this long: the checks below expect far less.
  Cdp.loadMs = 30_000;
  const timed = async (load: Promise<unknown>) => {
    const start = Date.now();
    await load;
    return Date.now() - start;
  };

  await check("uses a page once its form is drawn, not at a load event a sub-resource never lets come", async () => {
    routes = { "/join": () => page(`${FORM}<img src="/hang.png"><iframe src="https://tags.tracker.test/frame.html"></iframe>`) };
    const took = await timed(cdp.goto("https://www.site.test/join"));
    assert.ok(took < 3000, `goto took ${took} ms`);
    assert.equal(await cdp.exists("#create"), true);
  });

  await check("takes a script that never answers as stuck after 5 s", async () => {
    routes = { "/join": () => page(`${FORM}<img src="/hang.png"><script async src="https://tags.tracker.test/fp.js"></script>`) };
    const took = await timed(cdp.goto("https://www.site.test/join"));
    assert.ok(took >= 4500 && took < 7000, `goto took ${took} ms`);
  });

  await check("waits for the site's own script still on its way before using its page", async () => {
    routes = {
      "/join": () => page(`${FORM}<img src="/hang.png"><script async src="/app.js"></script>`),
      "/app.js": async () => {
        await delay(2000);
        return new Response("window.siteReady = true;", { headers: { "content-type": "text/javascript" } });
      },
    };
    const took = await timed(cdp.goto("https://www.site.test/join"));
    assert.equal(await cdp.evaluate("window.siteReady === true"), true, `goto returned after ${took} ms, before the site's script ran`);
    assert.ok(took < 5000, `goto took ${took} ms`);
  });

  await check("waits for the site's own script on a window's first page too", async () => {
    routes = {
      "/join": () => page(`${FORM}<img src="/hang.png"><script async src="/app.js"></script>`),
      "/app.js": async () => {
        await delay(2000);
        return new Response("window.siteReady = true;", { headers: { "content-type": "text/javascript" } });
      },
    };
    const fresh = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: partition } });
    const first = new Cdp(fresh.webContents, new AbortController().signal);
    first.attach();
    try {
      await first.goto("https://www.site.test/join");
      assert.equal(await first.evaluate("window.siteReady === true"), true, "goto returned before the site's script ran");
    } finally {
      first.detach();
      fresh.destroy();
    }
  });

  await check("waits for a form the page draws late, though its load event never comes", async () => {
    routes = { "/join": () => page(`<main id="root">Loading...</main><img src="/hang.png"><script>setTimeout(() => { root.innerHTML = ${JSON.stringify(FORM)}; }, 1500);</script>`) };
    const took = await timed(cdp.goto("https://www.site.test/join"));
    assert.equal(await cdp.exists("#create"), true, `goto returned after ${took} ms, before the form showed`);
    assert.ok(took < 5000, `goto took ${took} ms`);
  });

  await check("waits for the data a page draws its form from, past its header shown meanwhile", async () => {
    routes = {
      "/join": () => page(`${HEADER}<main id="root">Loading...</main><img src="/hang.png">
        <script>fetch("/api/form").then(r => r.text()).then(() => { root.innerHTML = ${JSON.stringify(FORM)}; });</script>`),
      "/api/form": async () => {
        await delay(1500);
        return json(200, { fields: 3 });
      },
    };
    const took = await timed(cdp.goto("https://www.site.test/join"));
    assert.equal(await cdp.exists("#create"), true, `goto returned after ${took} ms, before the form showed`);
  });

  await check("fills a form a page still loading draws after it was opened, past its header shown first", async () => {
    routes = { "/join": () => page(`${HEADER}<main id="root">Loading...</main><img src="/hang.png"><script>setTimeout(() => { root.innerHTML = ${JSON.stringify(FORM)}; }, 2500);</script>`) };
    await cdp.goto("https://www.site.test/join");
    const reasons: string[] = [];
    const ctx: AdapterContext = { cdp, profile: { ...testProfile, accountPassword: "correct horse battery" }, log: () => {}, handOff: async (reason) => void reasons.push(reason) };
    assert.equal(await fillSteps(ctx, RULES), "final-step");
    assert.deepEqual(reasons, []);
  });

  await check("uses a page with nothing to fill at its load event, as before", async () => {
    routes = {
      "/done": () => page(`<p>Thanks for joining. Check your email to finish your account.</p><img src="/slow.png">`),
      "/slow.png": async () => {
        await delay(2000);
        return new Response("", { headers: { "content-type": "image/png" } });
      },
    };
    const took = await timed(cdp.goto("https://www.site.test/done"));
    assert.ok(took >= 1900 && took < 5000, `goto took ${took} ms`);
  });

  await check("follows the page's own redirect as it is read, to the page it goes to", async () => {
    routes = {
      "/join": () => page(`${FORM}<img src="/hang.png"><script>setTimeout(() => location.replace("/register"), 50);</script>`),
      "/register": async () => {
        await delay(500);
        return page(`<h2 id="register">Register</h2>${FORM}<img src="/hang.png">`);
      },
    };
    await cdp.goto("https://www.site.test/join");
    assert.equal(new URL(cdp.url()).pathname, "/register");
    assert.equal(await cdp.exists("#register"), true);
  });

  await check("never takes the last page, still loading, for the one being opened", async () => {
    routes = {
      "/join": () => page(`${FORM}<img src="/hang.png">`),
      "/other": async () => {
        await delay(1500);
        return page(`<h2 id="other">Other site</h2>${FORM}<img src="/hang.png">`);
      },
    };
    await cdp.goto("https://www.site.test/join");
    await cdp.goto("https://www.site.test/other");
    assert.equal(await cdp.exists("#other"), true);
  });

  await check("still fails a page that can't be opened, with the last page left showing", async () => {
    routes = {
      "/join": () => page(`${FORM}<img src="/hang.png">`),
      "/down": async () => {
        await delay(500);
        return Response.error();
      },
    };
    await cdp.goto("https://www.site.test/join");
    await assert.rejects(cdp.goto("https://www.site.test/down", false));
  });

  await check("reads a page still loading at once, where executeJavaScript waits for its load", async () => {
    routes = { "/join": () => page(`${FORM}<img src="/hang.png">`) };
    await cdp.goto("https://www.site.test/join");
    const took = await timed(readPage(contents, "document.title", 5000, "unanswered"));
    assert.equal(await readPage(contents, "document.title", 5000, "unanswered"), "Site");
    assert.ok(took < 1000, `read took ${took} ms`);
  });

  /** Fills and sends FORM at /join (its create button doing `onSubmit`), with how long the run took from the click on, and what it handed off. */
  const send = async (onSubmit: string) => {
    routes["/join"] = () => page(formSending(onSubmit));
    await cdp.goto("https://www.site.test/join");
    let clicked = 0;
    const reasons: string[] = [];
    const ctx: AdapterContext = {
      cdp, profile: { ...testProfile, accountPassword: "correct horse battery" }, allowSubmit: true,
      replies: (at) => replies.since(at), sending: () => replies.sending(),
      log: (line) => {
        if (/clicking "Create Account"/.test(line)) clicked = Date.now();
      },
      handOff: async (reason) => void reasons.push(reason),
    };
    const outcome = await fillSteps(ctx, RULES);
    return { outcome, reasons, took: Date.now() - clicked };
  };

  await check("ends the wait after a create click once the site's reply says what is wrong", async () => {
    routes = { "/api/register": () => json(400, { errors: [{ field: "phone", message: "Please enter a valid phone number." }] }) };
    const sent = await send(`fetch("/api/register", { method: "POST", body: "{}" });`);
    assert.equal(sent.outcome, "submitted");
    assert.match(sent.reasons[0] ?? "", /^The site hasn't created the account yet\. It answered: "Please enter a valid phone number\."/);
    assert.ok(sent.took < 5000, `the run took ${sent.took} ms after the click`);
  });

  await check("ends the wait after a create click once the page shows the site's error", async () => {
    routes = {};
    const sent = await send(`setTimeout(() => f.insertAdjacentHTML("afterbegin", "<p role=alert>Something went wrong. Please try again later.</p>"), 300);`);
    assert.equal(sent.outcome, "submitted");
    assert.match(sent.reasons[0] ?? "", /It says: "Something went wrong\. Please try again later\."/);
    assert.ok(sent.took < 5000, `the run took ${sent.took} ms after the click`);
  });

  await check("waits past a reply that reports nothing wrong, for the page that comes after it", async () => {
    routes = {
      "/api/register": () => json(200, { success: true }),
      "/welcome": () => page(`<p>Welcome! Your account is ready.</p>`),
    };
    const sent = await send(`fetch("/api/register", { method: "POST", body: "{}" }).then(() => setTimeout(() => (location.href = "/welcome"), 2500));`);
    assert.equal(sent.outcome, "submitted");
    assert.deepEqual(sent.reasons, []);
    assert.equal(new URL(cdp.url()).pathname, "/welcome");
  });

  await check("waits for the page the create click opens, slow to come, past the page's own message meanwhile", async () => {
    routes = {
      "/welcome": async () => {
        await delay(3000);
        return page(`<p>Welcome! Your account is ready.</p>`);
      },
    };
    const sent = await send(`f.insertAdjacentHTML("afterbegin", "<p role=alert>Creating your account, one moment please...</p>"); location.href = "/welcome";`);
    assert.equal(sent.outcome, "submitted");
    assert.deepEqual(sent.reasons, []);
    assert.equal(new URL(cdp.url()).pathname, "/welcome");
  });

  await check("waits for the site's reply to a create click, slow to come, past the page's own message meanwhile", async () => {
    routes = {
      "/api/register": async () => {
        await delay(3000);
        return json(200, { success: true });
      },
      "/welcome": () => page(`<p>Welcome! Your account is ready.</p>`),
    };
    const sent = await send(`f.insertAdjacentHTML("afterbegin", "<p role=alert>Creating your account, one moment please...</p>"); fetch("/api/register", { method: "POST", body: "{}" }).then(() => (location.href = "/welcome"));`);
    assert.equal(sent.outcome, "submitted");
    assert.deepEqual(sent.reasons, []);
    assert.equal(new URL(cdp.url()).pathname, "/welcome");
  });

  replies.stop();
  cdp.detach();
  win.destroy();
  const failed = results.filter(([, error]) => error).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  app.exit(failed ? 1 : 0);
});
