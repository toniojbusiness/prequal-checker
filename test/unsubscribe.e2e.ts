// Unsubscribing as an email offers (src/main/unsubscribe.ts) inside Electron, over local pages
// served under made-up hosts: RFC 8058's one-click POST, an unsubscribe page that says it is done,
// one with a confirm button, one that asks to sign in, one that asks for more than a click, and
// one that doesn't load. The page window keeps no cookie between pages and opens no pop-up.
import { app } from "electron";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { oneClickUnsubscribe, pageUnsubscribe } from "../src/main/unsubscribe";
import { keepInBackground } from "../src/main/background";
import { check, finish } from "./e2eChecks";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const HOSTS = ["news.example.test", "popup.example.test"];
// Every made-up host is this machine: nothing here leaves it.
app.commandLine.appendSwitch("host-resolver-rules", HOSTS.map((host) => `MAP ${host} 127.0.0.1`).join(", "));

let port = 0;
const at = (host: string, rest: string) => `http://${host}:${port}${rest}`;
/** What each request to the made-up hosts was: method, path, body and the cookies it carried. */
const asked: Array<{ method: string; url: string; body: string; cookie: string }> = [];

const page = (body: string) => `<!doctype html><title>Email preferences</title><body>${body}</body>`;
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk: Buffer) => (body += chunk.toString()));
  req.on("end", () => {
    asked.push({ method: req.method ?? "", url: req.url ?? "", body, cookie: req.headers.cookie ?? "" });
    const html = (text: string, headers: Record<string, string> = {}) => res.writeHead(200, { "content-type": "text/html", ...headers }).end(page(text));
    const url = req.url ?? "/";
    if (url === "/one-click" && req.method === "POST") return res.writeHead(200).end("ok");
    if (url === "/gone") return res.writeHead(410).end();
    if (url === "/done") return html("<h1>You have been unsubscribed.</h1>", { "set-cookie": "seen=1; Path=/" });
    if (url === "/confirm") return html(`<p>Unsubscribe from Example's emails?</p><form method="post" action="/confirmed"><button type="submit">Unsubscribe</button></form>`);
    if (url === "/confirmed") return html("<p>Done. You'll no longer receive these emails.</p>");
    if (url === "/sign-in") return html(`<form><label>Email <input type="email"></label><label>Password <input type="password"></label><button>Unsubscribe</button></form>`);
    if (url === "/choices") return html(`<form><label><input type="checkbox" checked> Weekly deals</label><label><input type="checkbox" checked> News</label><button type="button">Save choices</button></form>`);
    if (url === "/popup") return html(`<p>One moment</p><script>window.open("${at("popup.example.test", "/ad")}")</script><button type="button" onclick="document.body.innerHTML='<p>You are now unsubscribed.</p>'">Confirm</button>`);
    res.writeHead(404).end();
  });
});

/** Local pages are http: the window may go only to them here, as it may go only to https ones for real. */
const local = (url: string) => /^http:\/\/[a-z.]+\.test:\d+\//.test(url);
const never = new AbortController().signal;

app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;

  await check("one-click: a POST of List-Unsubscribe=One-Click, without cookies; an expired address is a failure", async () => {
    // The main process's fetch, not Chromium, so its own address rather than a made-up host.
    assert.deepEqual(await oneClickUnsubscribe(`http://127.0.0.1:${port}/one-click`, never), { state: "unsubscribed", how: "one-click" });
    const sent = asked.at(-1)!;
    assert.deepEqual([sent.method, sent.body, sent.cookie], ["POST", "List-Unsubscribe=One-Click", ""]);
    const gone = await oneClickUnsubscribe(`http://127.0.0.1:${port}/gone`, never);
    assert.equal(gone.state, "failed");
    assert.match(gone.why!, /expired/);
  });

  await check("a page that says it is done at once", async () => {
    assert.deepEqual(await pageUnsubscribe(at("news.example.test", "/done"), never, { allowed: local }), { state: "unsubscribed", how: "page" });
  });

  await check("a page with one confirm button: clicked once, then it says so; no cookie from the page before", async () => {
    assert.deepEqual(await pageUnsubscribe(at("news.example.test", "/confirm"), never, { allowed: local }), { state: "unsubscribed", how: "page" });
    assert.ok(asked.some((a) => a.method === "POST" && a.url === "/confirmed"));
    assert.ok(asked.filter((a) => a.url === "/confirm" || a.url === "/confirmed").every((a) => a.cookie === ""), "the last page's cookie is gone");
  });

  await check("a page that asks to sign in is left to the user, nothing clicked", async () => {
    const before = asked.length;
    const attempt = await pageUnsubscribe(at("news.example.test", "/sign-in"), never, { allowed: local });
    assert.equal(attempt.state, "needs-you");
    assert.match(attempt.why!, /sign in/);
    assert.equal(asked.length, before + 1, "only the page itself was asked for");
  });

  await check("a page that asks for more than one click is left to the user", async () => {
    const attempt = await pageUnsubscribe(at("news.example.test", "/choices"), never, { allowed: local });
    assert.equal(attempt.state, "needs-you");
    assert.match(attempt.why!, /more than one click/);
  });

  await check("a page that opens a pop-up: the pop-up never opens, and its button still confirms", async () => {
    assert.deepEqual(await pageUnsubscribe(at("news.example.test", "/popup"), never, { allowed: local }), { state: "unsubscribed", how: "page" });
    assert.ok(!asked.some((a) => a.url === "/ad"));
  });

  await check("a page that doesn't load is a failure, tried again later; an http link is never opened for real", async () => {
    const missing = await pageUnsubscribe(at("news.example.test", "/nothing-here"), never, { allowed: local });
    assert.equal(missing.state, "failed");
    assert.match(missing.why!, /answered 404/);
    const before = asked.length;
    const http = await pageUnsubscribe(at("news.example.test", "/done"), never);
    assert.equal(http.state, "needs-you");
    assert.match(http.why!, /isn't a secure page/);
    assert.equal(asked.length, before, "not asked for");
  });

  server.close();
  finish();
});
