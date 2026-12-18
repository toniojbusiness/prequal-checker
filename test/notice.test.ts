// The owner's notice (src/main/notice.ts): which files make a notice and which none, that a check
// that fails keeps the notice before, and that the app tells the sidebar only of a change.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { Notices, NOTICE_MAX_TEXT, parseNotice } from "../src/main/notice";
import { TELEGRAM_NOTICE } from "../src/shared/contact";
import { noticeKey } from "../src/renderer/notice";
import type { NoticeView } from "../src/shared/types";

const TELEGRAM = TELEGRAM_NOTICE;

test("a file with text and an https link is a notice", () => {
  assert.deepEqual(parseNotice(JSON.stringify(TELEGRAM)), TELEGRAM);
  assert.deepEqual(parseNotice(JSON.stringify({ text: "Maintenance tonight" })), { text: "Maintenance tonight", url: null });
});

test("missing, empty or malformed files are no notice", () => {
  for (const body of ["", "   ", "{}", "null", "[]", '"text"', "{not json", JSON.stringify({ text: "" }), JSON.stringify({ text: "   " }), JSON.stringify({ text: 42 }), JSON.stringify({ url: TELEGRAM.url })]) {
    assert.equal(parseNotice(body), null, body);
  }
  assert.equal(parseNotice(JSON.stringify({ text: "x".repeat(NOTICE_MAX_TEXT + 1) })), null);
  assert.equal(parseNotice(JSON.stringify({ text: "x", padding: "y".repeat(20_000) })), null);
});

test("the text is one line of plain text, HTML left as it is written", () => {
  assert.deepEqual(parseNotice(JSON.stringify({ text: "  Two\nlines\t and\u0000 more  " })), { text: "Two lines and more", url: null });
  assert.deepEqual(parseNotice(JSON.stringify({ text: "<b>bold</b> <img src=x onerror=alert(1)>" })), { text: "<b>bold</b> <img src=x onerror=alert(1)>", url: null });
  assert.deepEqual(parseNotice(JSON.stringify({ text: "abc\u202edef" })), { text: "abcdef", url: null });
});

test("only an https:// link is kept", () => {
  for (const url of ["http://t.me/keionlv", "javascript:alert(1)", "file:///etc/passwd", "t.me/keionlv", "https://user:pass@t.me/x", 42, ""]) {
    assert.deepEqual(parseNotice(JSON.stringify({ text: "Hi", url })), { text: "Hi", url: null }, String(url));
  }
});

/** A Notices reading `answers` in turn, and what it told the sidebar. */
function notices(answers: (() => Response | Promise<Response>)[]) {
  const changed: NoticeView[] = [];
  const asked: { url: string; init: RequestInit | undefined }[] = [];
  const reader = new Notices({
    downloadsUrl: "https://downloads.example/",
    changed: (view) => changed.push(view),
    log: () => undefined,
    fetch: (async (url: string, init?: RequestInit) => {
      asked.push({ url, init });
      return answers.shift()!();
    }) as typeof fetch,
  });
  return { reader, changed, asked };
}

test("it reads <downloadsUrl>/notice.json without credentials, and tells only of a change", async () => {
  const body = JSON.stringify(TELEGRAM);
  const { reader, changed, asked } = notices([() => new Response(body), () => new Response(body), () => new Response("", { status: 403 })]);
  await reader.check();
  await reader.check();
  assert.deepEqual(reader.current(), TELEGRAM);
  assert.deepEqual(changed, [TELEGRAM]);
  assert.equal(asked[0]!.url, "https://downloads.example/notice.json");
  assert.equal(asked[0]!.init?.credentials, "omit");
  // Cleared (S3 answers 403 for a missing key behind CloudFront): no notice.
  await reader.check();
  assert.equal(reader.current(), null);
  assert.deepEqual(changed, [TELEGRAM, null]);
});

test("a read that fails keeps the notice before", async () => {
  const { reader, changed } = notices([
    () => new Response(JSON.stringify(TELEGRAM)),
    () => {
      throw new TypeError("fetch failed");
    },
    () => new Response("", { status: 503 }),
  ]);
  await reader.check();
  await reader.check();
  await reader.check();
  assert.deepEqual(reader.current(), TELEGRAM);
  assert.equal(changed.length, 1);
});

test("a dismissal is kept for the exact notice, so a changed one shows again", () => {
  assert.equal(noticeKey(TELEGRAM), noticeKey({ ...TELEGRAM }));
  assert.notEqual(noticeKey(TELEGRAM), noticeKey({ ...TELEGRAM, text: `${TELEGRAM.text}!` }));
  assert.notEqual(noticeKey(TELEGRAM), noticeKey({ ...TELEGRAM, url: null }));
});

/** `expression` evaluated with notice.mjs's exports in scope, in plain Node, as npm run notice runs it. */
function script(expression: string): unknown {
  const file = path.resolve("scripts/notice.mjs");
  const code = `import(${JSON.stringify(file)}).then((n) => { try { console.log(JSON.stringify({ value: (${expression})(n) })); } catch (err) { console.log(JSON.stringify({ error: err.message })); } })`;
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}

test("npm run notice publishes a file the app reads as it was written", () => {
  const { value } = script(`(n) => n.noticeFile(${JSON.stringify(TELEGRAM.text)}, ${JSON.stringify(TELEGRAM.url)})`) as { value: string };
  assert.deepEqual(parseNotice(value), TELEGRAM);
  const plain = script(`(n) => n.noticeFile("Back soon")`) as { value: string };
  assert.deepEqual(parseNotice(plain.value), { text: "Back soon", url: null });
});

test("npm run notice refuses what the app would show as no notice", () => {
  for (const call of [`n.noticeFile("")`, `n.noticeFile("two\\nlines")`, `n.noticeFile("x".repeat(${NOTICE_MAX_TEXT + 1}))`, `n.noticeFile("Hi", "http://t.me/x")`, `n.noticeFile("Hi", "javascript:alert(1)")`, `n.noticeFile("Hi", "t.me/x")`]) {
    assert.ok((script(`(n) => ${call}`) as { error?: string }).error, call);
  }
});

test("npm run notice takes the environment first, then the text or --clear", () => {
  assert.deepEqual((script(`(n) => n.parseArgs(["prod", "Hello", "--url", "https://t.me/x"])`) as { value: unknown }).value, { env: "prod", text: "Hello", url: "https://t.me/x", clear: false, dryRun: false });
  assert.deepEqual((script(`(n) => n.parseArgs(["dev", "--clear", "--dry-run"])`) as { value: unknown }).value, { env: "dev", clear: true, dryRun: true });
  // --telegram is the contact's notice, the app's own TELEGRAM_NOTICE, which the workflow publishes where no text is typed.
  assert.deepEqual((script(`(n) => n.parseArgs(["prod", "--telegram"])`) as { value: unknown }).value, { env: "prod", ...TELEGRAM_NOTICE, clear: false, dryRun: false });
  for (const argv of [["dev", "--telegram", "Hi"], ["dev", "--telegram", "--clear"], ["dev", "--telegram", "--url", "https://t.me/x"]]) assert.ok((script(`(n) => n.parseArgs(${JSON.stringify(argv)})`) as { error?: string }).error, JSON.stringify(argv));
  for (const argv of [[], ["beta", "Hi"], ["dev", "Hi", "there"], ["dev", "--clear", "Hi"], ["dev", "--url", "https://t.me/x"], ["dev", "Hi", "--url"], ["dev", "--force"]]) {
    assert.ok((script(`(n) => n.parseArgs(${JSON.stringify(argv)})`) as { error?: string }).error, JSON.stringify(argv));
  }
});
