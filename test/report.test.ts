// A problem report (src/main/report.ts): what it takes out of the app's real logs before they are
// sent (a profile's values, emails, codes, tokens, keys, links' queries, the user's folder) and
// what it keeps for reading them (times, versions, stacks' lines, hosts); the logs it reads, the
// installer's UTF-16 one too, from their last whole line; a report cut to fit; sending it, signed
// in or out, and the owner's Reports panel's asks, against a stand-in for the backend's routes.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { AdminService } from "../src/main/api/adminService";
import { ApiClient } from "../src/main/api/apiClient";
import { ReportService } from "../src/main/api/reportService";
import { buildReport, logFiles, osName, previewOf, readTail, REPORT_BYTES, scrub, type ScrubContext } from "../src/main/report";

/** A made-up profile's values, as profiles.ts' savedValuesHere gives them. */
const PROFILE = ["Sam", "", "Sample", "jr", "1990-01-15", "000112222", "sam.sample@example.com", "sams", "5555550100", "mobile", "1 Example Street", "Apt 4", "Springfield", "IL", "62704", "50000", "rent", "Teacher", "Pa55word!Long#2026", "Acme Elementary"];
const MAC: ScrubContext = { secrets: PROFILE, home: "/Users/samsample" };
const WINDOWS: ScrubContext = { secrets: PROFILE, home: "C:\\Users\\Sam Sample" };

/** Lines as the app writes them (main.ts' appendLog: an ISO time, then the line), from its real logs. */
const UPDATES = [
  "2026-10-17T21:45:46.412Z Checking for update",
  "2026-10-17T21:45:46.801Z Found version 1.2.9 (url: OneProfile-1.2.9-mac-universal.zip, OneProfile-1.2.9-mac-universal.dmg)",
  "2026-10-17T21:45:46.803Z Downloading https://d1szvn61jilevt.cloudfront.net/releases/OneProfile-1.2.9-mac-universal.zip",
  "2026-10-17T21:45:58.652Z Update 1.2.9 checks out: its SHA-512, the release's signature, com.oneprofile.app 1.2.9 and its code signature",
  "2026-10-17T21:46:01.499Z Installing 1.2.9 in /Applications/OneProfile.app once OneProfile has quit, then opening it",
  "2026-10-17T21:46:18.054Z Updates on (install), from https://d1szvn61jilevt.cloudfront.net/releases, at version 1.2.9",
  "2026-10-17T21:46:28.177Z Update for version 1.2.9 is not available (latest version: 1.2.9, downgrade is disallowed).",
  "2026-10-16T16:16:18.018Z Generated new staging user ID: 3cd19cab-cbb5-5d4f-ada9-0e81c2fe1740",
].join("\n");
const NOTICE = "2026-10-17T16:32:06.530Z Notice: Questions or problems? Message me on Telegram: @toniojx (my Reddit, u/tonioreign, was banned). (https://t.me/toniojx)";
const ERRORS = [
  "2026-10-15T19:46:46.644Z UNCAUGHT EXCEPTION TypeError: Invalid URL",
  "        at new URL (node:internal/url:895:25)",
  "        at Debugger.onMessage (/Users/samsample/prequal-checker/dist/main.js:19089:17)",
  "        at Debugger.emit (node:events:514:28)",
  "2026-10-15T19:46:46.644Z WARNING Something went wrong in the app: Invalid URL. It goes on; the details are in logs/errors.log.",
  "2026-10-15T19:47:02.101Z GET /me couldn't reach the backend (ENOTFOUND)",
  "2026-10-15T19:47:03.000Z POST /sessions/lease answered 409 (session_in_use)",
  "2026-10-15T19:47:04.000Z JOB 0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b SPOOL acme-signup for signup in profile Sam, live, started 2026-10-15T19:47:04.000Z",
].join("\n");
/** The installer's lines (build/installer.nsh's log: its local time, which program, its version). */
const INSTALL = [
  "2026-10-17 14:03:22 installer 1.2.9: started on Windows 10.0 build 26100: C:\\Users\\Sam Sample\\Downloads\\OneProfile-1.2.9-win-x64.exe",
  "2026-10-17 14:03:22 installer 1.2.9: looking for OneProfile running from C:\\Users\\Sam Sample\\AppData\\Local\\Programs\\OneProfile\\",
  "2026-10-17 14:03:22 installer 1.2.9:   process 11234: C:\\Users\\Sam Sample\\AppData\\Local\\Programs\\OneProfile\\OneProfile.exe",
  "2026-10-17 14:03:25 installer 1.2.9:   all closed after 2140 ms",
  "2026-10-17 14:03:25 installer 1.2.9: installed: 1.2.8; its uninstaller C:\\Users\\Sam Sample\\AppData\\Local\\Programs\\OneProfile\\Uninstall OneProfile.exe replaced with this version's, which removes it now",
  "2026-10-17 14:03:26 uninstaller 1.2.9:   process 4420 can't be ended: Windows refused it (error 5)",
].join("\r\n");

test("the app's own update, notice and error lines go as they are written, but for the user's folder", () => {
  assert.equal(scrub(UPDATES, MAC), UPDATES);
  assert.equal(scrub(NOTICE, MAC), NOTICE);
  assert.equal(scrub(ERRORS, MAC), ERRORS.replace("/Users/samsample/", "~/").replace("in profile Sam,", "in profile [profile],"));
});

test("the installer's log keeps its steps, versions and times; the user's folder is ~", () => {
  const scrubbed = scrub(INSTALL, WINDOWS);
  assert.ok(!/Sam|Sample/.test(scrubbed), scrubbed);
  assert.match(scrubbed, /^2026-10-17 14:03:22 installer 1\.2\.9: started on Windows 10\.0 build \[number\]: ~\\Downloads\\OneProfile-1\.2\.9-win-x64\.exe/);
  assert.match(scrubbed, /installed: 1\.2\.8; its uninstaller ~\\AppData\\Local\\Programs\\OneProfile\\Uninstall OneProfile\.exe replaced/);
  assert.match(scrubbed, /process \[number\]: ~\\AppData/);
  assert.match(scrubbed, /Windows refused it \(error 5\)/);
  // Another user's folder, with a space in its name, is named by no one.
  assert.equal(scrub("from C:\\Users\\Jordan Lee\\AppData\\Local\\x.exe and /Users/jordan/Library and /home/jo/x", { secrets: [], home: "" }), "from C:\\Users\\[user]\\AppData\\Local\\x.exe and /Users/[user]/Library and /home/[user]/x");
});

test("every saved value of a profile is taken out, whole words only, whatever its case", () => {
  const line = "2026-10-17T10:00:00.000Z WARNING acme-signup said: \"SAM SAMPLE, 1 Example Street Apt 4, Springfield IL 62704 isn't valid\" (born 1990-01-15, earns 50000, Teacher at Acme Elementary, password Pa55word!Long#2026)";
  const scrubbed = scrub(line, MAC);
  for (const value of PROFILE.filter((v) => v.length >= 3)) assert.ok(!scrubbed.toLowerCase().includes(value.toLowerCase()), `${value}: ${scrubbed}`);
  assert.equal(scrubbed, "2026-10-17T10:00:00.000Z WARNING acme-signup said: \"[profile] [profile], [profile] [profile], [profile] IL [profile] isn't valid\" (born [profile], earns [profile], [profile] at [profile], password [profile])");
  // A short value ("IL", "jr") is left alone, and a saved word inside another word isn't taken out of it.
  assert.equal(scrub("current rental: rent", MAC), "current rental: [profile]");
});

test("what is shaped like someone's goes too: emails, codes, numbers, SSNs, cards, phones, dates and IP addresses", () => {
  const none: ScrubContext = { secrets: [], home: "" };
  const cases: Array<[string, string]> = [
    ["Couldn't sign in jordan.lee+promo@example.co.uk", "Couldn't sign in [email]"],
    ["Typed the code 482913 into Acme", "Typed the code [number] into Acme"],
    ["SSN 123-45-6789 refused", "SSN [ssn] refused"],
    ["card 4111 1111 1111 1111 declined", "card [card] declined"],
    ["call (555) 555-0100 or 555.555.0101", "call [phone] or [phone]"],
    ["born 01/15/1990", "born [date]"],
    ["from 203.0.113.9, not 127.0.0.1", "from [ip], not 127.0.0.1"],
    ["ZIP 90210 and $85000", "ZIP [number] and $[number]"],
  ];
  for (const [line, expected] of cases) assert.equal(scrub(line, none), expected, line);
});

test("tokens, keys, credentials and links' queries go; a link keeps its host and page", () => {
  const none: ScrubContext = { secrets: [], home: "" };
  const jwt = "eyJraWQiOiJhYmMiLCJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NSIsInRva2VuX3VzZSI6ImFjY2VzcyJ9.c2lnbmF0dXJlLXNpZ25hdHVyZQ";
  const cases: Array<[string, string]> = [
    [`Authorization: Bearer ${jwt}`, "Authorization: Bearer [token]"],
    [`{"accessToken":"${jwt}","refreshToken":"abcDEF123ghiJKL456mnoPQR789stuVWX012yz"}`, '{"accessToken":"[token]","refreshToken":"[redacted]"}'],
    ["x-machine-key: q5Yc0b5a4f7e3c1d4e2f9a8b7c6d5e4f3a2bQ5yC0b5", "x-machine-key: [redacted]"],
    ["password=hunter2!x and code: X7K2P9", "password=[redacted] and code: [redacted]"],
    ["AKIAIOSFODNN7EXAMPLE and sk_live_51Habc123XYZ", "[key] and [key]"],
    ["sha 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08", "sha [key]"],
    ["opened https://www.acme.example/account/verify/8f3a9b2c4d?email=sam%40example.com&code=482913#done.", "opened https://www.acme.example/account/verify/[id]?[query]#[fragment]."],
    ["see https://user:pass@acme.example/a/b", "see https://acme.example/a/b"],
    ["at https://acme.example/users/123456/confirm)", "at https://acme.example/users/[id]/confirm)"],
  ];
  for (const [line, expected] of cases) assert.equal(scrub(line, none), expected, line);
  // What a log needs to be read stays: an error's code, an HTTP status, a flag, a UUID, a version, a time.
  for (const kept of ["code: ENOTFOUND", "statusCode: 403", "secure: true", "installation 0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", "version 1.3.0-beta.1", "at 2026-10-17T21:45:46.412Z", "main.js:19089:17"]) assert.equal(scrub(kept, none), kept, kept);
});

test("a log's last part is read from its first whole line, UTF-8 or the installer's UTF-16", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-report-test-"));
  try {
    const utf8 = path.join(dir, "errors.log");
    writeFileSync(utf8, "first line\nsecond line\nthird line\n");
    assert.deepEqual(readTail(utf8), { text: "first line\nsecond line\nthird line\n", truncated: false });
    assert.deepEqual(readTail(utf8, 15), { text: "third line\n", truncated: true });
    const utf16 = path.join(dir, "install.log");
    writeFileSync(utf16, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(INSTALL + "\r\n", "utf16le")]));
    assert.deepEqual(readTail(utf16), { text: `${INSTALL.replace(/\r\n/g, "\n")}\n`, truncated: false });
    const tail = readTail(utf16, 120)!;
    assert.equal(tail.truncated, true);
    assert.equal(tail.text, "2026-10-17 14:03:26 uninstaller 1.2.9:   process 4420 can't be ended: Windows refused it (error 5)\n");
    assert.equal(readTail(path.join(dir, "missing.log")), null);

    // The app's logs, errors.log first, then the installer's on Windows alone.
    const userData = path.join(dir, "userData");
    mkdirSync(path.join(userData, "logs"), { recursive: true });
    for (const name of ["updates.log", "notice.log", "errors.log", "not-a-log.txt"]) writeFileSync(path.join(userData, "logs", name), "x\n");
    const local = path.join(dir, "Local");
    mkdirSync(path.join(local, "OneProfile"), { recursive: true });
    writeFileSync(path.join(local, "OneProfile", "install.log"), "x");
    assert.deepEqual(logFiles(userData, "win32", local, "OneProfile").map((f) => path.relative(dir, f)), ["userData/logs/errors.log", "userData/logs/notice.log", "userData/logs/updates.log", "Local/OneProfile/install.log"].map((f) => f.split("/").join(path.sep)));
    assert.equal(logFiles(userData, "darwin", local, "OneProfile").length, 3);
    assert.deepEqual(logFiles(path.join(dir, "none"), "darwin", undefined, "OneProfile"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a report is the app, the scrubbed note and logs, cut to fit under the backend's most, the oldest lines first", () => {
  const app = { version: "1.2.9", environment: "prod" as const, build: "customer" as const, platform: "darwin" as const, arch: "arm64", os: osName("darwin", "15.6") };
  const logs: Record<string, string> = { "/x/errors.log": ERRORS, "/x/updates.log": UPDATES };
  const report = buildReport({ note: "  It froze after I typed 1 Example Street\u0007 ", app, files: Object.keys(logs), context: MAC, read: (file) => ({ text: logs[file]!, truncated: false }) });
  assert.equal(report.note, "It froze after I typed [profile]");
  assert.deepEqual(report.app, { ...app, os: "macOS 15.6" });
  assert.deepEqual(report.logs.map((log) => log.name), ["errors.log", "updates.log"]);
  assert.ok(!report.logs[0]!.text.includes("samsample"));
  assert.equal(buildReport({ note: "   ", app, files: [], context: MAC }).note, null);

  const huge = Array.from({ length: 6000 }, (_, i) => `2026-10-17T10:00:00.000Z line ${"x".repeat(60)} ${i < 10 ? "0" : ""}`).join("\n");
  const big = buildReport({ note: "", app, files: ["/a.log", "/b.log", "/c.log", "/d.log", "/e.log", "/f.log"], context: MAC, read: () => ({ text: huge, truncated: false }) });
  assert.ok(Buffer.byteLength(JSON.stringify(big)) < REPORT_BYTES);
  assert.ok(big.logs.every((log) => log.truncated && log.text.endsWith(huge.slice(-200))), "each keeps its newest lines");
  const preview = previewOf("p1", report, "sam@example.com");
  assert.deepEqual([preview.id, preview.account, preview.logs[1]!.bytes, preview.bytes], ["p1", "sam@example.com", Buffer.byteLength(UPDATES), Buffer.byteLength(JSON.stringify(report))]);
});

/** A stand-in for the backend's report routes on a loopback port: each request kept with its token, answered `answer`'s way. */
async function backend(answer: (url: string) => { status: number; body: unknown }) {
  const seen: Array<{ url: string; authorization: string | undefined; body: Record<string, unknown> }> = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      seen.push({ url: req.url ?? "", authorization: req.headers.authorization, body: JSON.parse(body || "{}") });
      const { status, body: out } = answer(req.url ?? "");
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(out));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { seen, base, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

const SENT = { report: { reportId: "3f2a9c1b-0000-4000-8000-000000000001", at: "2026-10-17T21:46:00Z" } };
const BODY = { note: "It froze", app: { version: "1.2.9", environment: "prod" as const, build: "customer" as const, platform: "darwin" as const, arch: "arm64", os: "macOS 15.6" }, logs: [] };
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";

test("signed in, a report goes with the account; a token the API turns away, or none, sends it signed out with the installation's id and no token", async () => {
  let refuse = false;
  const server = await backend((url) => (url === "/reports" && refuse ? { status: 401, body: { message: "Unauthorized" } } : { status: 201, body: SENT }));
  try {
    const api = new ApiClient({ baseUrl: server.base, token: async () => "the-token", installationId: () => INSTALLATION, retryDelayMs: 1 });
    const open = new ApiClient({ baseUrl: server.base, retryDelayMs: 1 });
    let signedIn = true;
    const reports = new ReportService(api, open, { signedIn: () => signedIn, installationId: () => INSTALLATION });
    assert.equal(await reports.send(BODY), "Thanks. Your report was sent: its reference is 3F2A9C1B. We'll look into it.");
    assert.deepEqual([server.seen[0]!.url, server.seen[0]!.authorization, server.seen[0]!.body], ["/reports", "Bearer the-token", BODY]);
    refuse = true;
    await reports.send(BODY);
    assert.deepEqual(server.seen.slice(1).map((r) => [r.url, r.authorization, r.body.installationId]), [["/reports", "Bearer the-token", undefined], ["/reports/signed-out", undefined, INSTALLATION]]);
    signedIn = false;
    await reports.send(BODY);
    assert.deepEqual([server.seen[3]!.url, server.seen[3]!.authorization], ["/reports/signed-out", undefined]);
    // A sign-in whose token can't be had (its refresh failed) reports signed out too.
    const broken = new ReportService(new ApiClient({ baseUrl: server.base, token: async () => Promise.reject(new Error("refresh failed")) }), open, { signedIn: () => true, installationId: () => INSTALLATION });
    await broken.send(BODY);
    assert.equal(server.seen.at(-1)!.url, "/reports/signed-out");
    await assert.rejects(new ReportService(null, null, { signedIn: () => false, installationId: () => INSTALLATION }).send(BODY), /no server to send a report to/);
  } finally {
    await server.close();
  }
});

test("a report refused says why, in words", async () => {
  const cases: Array<[number, unknown, RegExp]> = [
    [429, { error: "reports_limit", limit: "installation", perDay: 5, nextReportAt: "2026-10-18T00:00:00Z" }, /most problem reports for today/],
    [413, { error: "report_too_large", maxBytes: 262144 }, /too big to send/],
    [429, { message: "Too Many Requests" }, /Too many reports are being sent right now/],
    [500, { error: "internal_error" }, /couldn't be sent/],
  ];
  for (const [status, body, words] of cases) {
    const server = await backend(() => ({ status, body }));
    try {
      const open = new ApiClient({ baseUrl: server.base, retryDelayMs: 1 });
      await assert.rejects(new ReportService(open, open, { signedIn: () => false, installationId: () => INSTALLATION }).send(BODY), words);
    } finally {
      await server.close();
    }
  }
  const offline = new ApiClient({ baseUrl: "http://127.0.0.1:9", retryDelayMs: 1, timeoutMs: 2000 });
  await assert.rejects(new ReportService(offline, offline, { signedIn: () => false, installationId: () => INSTALLATION }).send(BODY), /Can't reach OneProfile's server/);
});

test("the owner's Reports panel: the list made safe to show, a report whole, and a refusal in words", async () => {
  const listed = {
    reports: [
      { reportId: "3f2a9c1b-0000-4000-8000-000000000001", at: "2026-10-17T21:46:00Z", userId: "c0", email: "jordan@example.com", installationId: INSTALLATION, version: "1.2.9", environment: "prod", platform: "darwin", os: "macOS 15.6", note: "It froze", bytes: 4210, logs: ["errors.log", 3] },
      { reportId: "8c41d7e0-0000-4000-8000-000000000002", at: "2026-10-17T20:00:00Z", userId: null, email: null, installationId: INSTALLATION, version: "1.2.8", environment: null, platform: "win32", os: null, note: null, bytes: -1, logs: null },
      { reportId: 7, at: "nonsense" },
    ],
  };
  const whole = { report: { reportId: "3f2a9c1b-0000-4000-8000-000000000001", at: "2026-10-17T21:46:00Z", received: "prod", userId: "c0", installationId: INSTALLATION, note: "It froze", app: { version: "1.2.9", environment: "prod", build: "customer", platform: "darwin", arch: "arm64", os: "macOS 15.6" }, logs: [{ name: "errors.log", text: "line\n", truncated: true }, { name: 3 }] } };
  const server = await backend((url) => (url === "/admin/reports" ? { status: 200, body: listed } : url.endsWith("0001") ? { status: 200, body: whole } : { status: 404, body: { error: "report_not_found" } }));
  try {
    const admin = new AdminService(new ApiClient({ baseUrl: server.base, token: async () => "t", retryDelayMs: 1 }));
    const rows = await admin.reports();
    assert.equal(rows.state, "ready");
    assert.deepEqual(rows.data, [
      { reportId: "3f2a9c1b-0000-4000-8000-000000000001", at: "2026-10-17T21:46:00Z", email: "jordan@example.com", signedIn: true, version: "1.2.9", environment: "prod", platform: "darwin", os: "macOS 15.6", note: "It froze", bytes: 4210, logs: ["errors.log"] },
      { reportId: "8c41d7e0-0000-4000-8000-000000000002", at: "2026-10-17T20:00:00Z", email: "", signedIn: false, version: "1.2.8", environment: "", platform: "win32", os: "", note: "", bytes: 0, logs: [] },
    ]);
    assert.deepEqual(await admin.report("3f2a9c1b-0000-4000-8000-000000000001"), { ...whole.report, logs: [{ name: "errors.log", text: "line\n", truncated: true }] });
    await assert.rejects(admin.report("8c41d7e0-0000-4000-8000-000000000002"), /That report is gone: reports are kept for 90 days/);
    await assert.rejects(admin.report("../../etc"), /isn't one of the list's/);
  } finally {
    await server.close();
  }
});
