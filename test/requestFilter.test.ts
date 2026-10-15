// The request filter's rules (src/main/requestFilter.ts): the blocked-domains file, and what a
// first-party-only load of a site may request.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { carries, firstParty, firstPartyOnlyRefusal, readBlockedHosts, registrableDomain, RequestFilter } from "../src/main/requestFilter";

test("reads a blocked-domains file's hosts, without comments, schemes, paths or wildcards", () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "pq-blocked-")), "blocked-domains.txt");
  writeFileSync(file, "b8t.shop\n# flagged on 2026-10-12\n  MJS4.net  \nhttps://findresultsquick.com/path?q=1\n*.parked.example\n\nnot a host\nb8t.shop\n");
  assert.deepEqual(readBlockedHosts(file), ["b8t.shop", "mjs4.net", "findresultsquick.com", "parked.example"]);
  assert.deepEqual(readBlockedHosts(path.join(tmpdir(), "no-such-blocked-domains.txt")), []);
});

test("tells a host's registrable domain", () => {
  assert.equal(registrableDomain("www.example.com"), "example.com");
  assert.equal(registrableDomain("shop.example.co.uk"), "example.co.uk");
  assert.equal(registrableDomain("example.com"), "example.com");
});

test("a first-party-only load allows the site's own domains, their subdomains and infrastructure, nothing else", () => {
  const site = { allowedDomains: ["www.teleflora.com", "login.teleflora-auth.net"] };
  for (const host of ["www.teleflora.com", "static.teleflora.com", "teleflora.com", "api.teleflora-auth.net", "cdn.jsdelivr.net", "fonts.gstatic.com", "fonts.googleapis.com", "acme.okta.com", "d1.cloudfront.net"]) assert.ok(firstParty(site, host), host);
  // The site's own CDN, on a domain of its own name.
  assert.ok(firstParty({ allowedDomains: ["target.com"] }, "assets.targetimg1.com"));
  assert.ok(!firstParty({ allowedDomains: ["target.com"] }, "client.px-cloud.net"));
  assert.ok(!firstParty({ allowedDomains: ["ae.com"] }, "aeads.net"), "a short name matches only its own domain");
  for (const host of ["www.googletagmanager.com", "connect.facebook.net", "www.google-analytics.com", "b8t.shop", "teleflora.com.evil.net", "www.googleapis.com", "bat.bing.com"]) assert.ok(!firstParty(site, host), host);
});

test("blocks blocked-domains hosts in every run, and third-party ones only in a first-party-only one", () => {
  const usual = new RequestFilter({ blockedHosts: ["b8t.shop"], firstPartyOnly: false });
  assert.equal(usual.verdict("https://cdn.b8t.shop/x.js", "script", 1), "blocked-domains");
  assert.equal(usual.verdict("https://www.googletagmanager.com/gtm.js", "script", 1), null);
  assert.equal(usual.verdict("data:text/html,hi", "mainFrame", 1), null);

  const strict = new RequestFilter({ blockedHosts: ["b8t.shop"], firstPartyOnly: true });
  strict.open({ id: 7, setWindowOpenHandler() {} } as unknown as Electron.WebContents, { allowedDomains: ["www.example.com"] });
  assert.equal(strict.verdict("https://cdn.example.com/app.js", "script", 7), null);
  assert.equal(strict.verdict("https://www.googletagmanager.com/gtm.js", "script", 7), "third-party");
  assert.equal(strict.verdict("https://elsewhere.net/", "mainFrame", 7), "redirect");
  assert.equal(strict.verdict("https://b8t.shop/", "mainFrame", 7), "blocked-domains");
  // A page open on no site, or a service worker's request, loads as usual but for blocked-domains.
  assert.equal(strict.verdict("https://www.googletagmanager.com/gtm.js", "script", 8), null);
  assert.equal(strict.verdict("https://www.googletagmanager.com/gtm.js", "script"), null);
});

test("--first-party-only goes with test loads and a --test-mode spool runner, never one that creates accounts", () => {
  const app = ["electron", "."];
  assert.equal(firstPartyOnlyRefusal([...app, "--isolated", "--test-run", "x-signup"]), null, "without the flag there is nothing to refuse");
  for (const mode of [["--test-run", "x-signup"], ["--test-yolo", "x-signup"], ["--explore", "x-signup"], ["--dump-site", "x-signup"], ["--health-check"]]) {
    assert.equal(firstPartyOnlyRefusal([...app, "--isolated", "--first-party-only", ...mode]), null, mode.join(" "));
  }
  assert.equal(firstPartyOnlyRefusal([...app, "--yolo-spool", "/tmp/spool-test", "--parallel", "2", "--test-mode", "--isolated", "--first-party-only"]), null);
  assert.match(firstPartyOnlyRefusal([...app, "--yolo-spool", "/tmp/spool", "--create-accounts", "--first-party-only"]) ?? "", /only in --test-mode/);
  assert.match(firstPartyOnlyRefusal([...app, "--yolo-spool", "/tmp/spool", "--test-mode", "--create-accounts", "--first-party-only"]) ?? "", /only in --test-mode/);
  assert.match(firstPartyOnlyRefusal([...app, "--yolo", "x-signup", "--create-accounts", "--first-party-only"]) ?? "", /is for --explore/);
});

test("a request carries a withheld value however it is written: an email in any case or URL-encoded, a number by its digits", () => {
  const values = ["Dana.Customer@example.com", "2065550100", "123456789"];
  assert.ok(carries("https://shop.example/api/lookup", '{"email":"dana.customer@example.com"}', values), "in a JSON body, in another case");
  assert.ok(carries("https://shop.example/code?email=Dana.Customer%40example.com", "", values), "URL-encoded in the address");
  assert.ok(carries("https://shop.example/signup", "email=dana.customer%40example.com&x=1", values), "form-encoded");
  assert.ok(carries("https://shop.example/track", "phone=(206) 555-0100", values), "a phone, formatted");
  assert.ok(carries("https://shop.example/apply", "ssn=123-45-6789", values), "an SSN, with dashes");
  assert.ok(!carries("https://shop.example/track", "phone=(206) 555-010", values), "the digits typed before the last");
  assert.ok(!carries("https://shop.example/api/lookup", '{"email":"dana.customer@example.co"}', values), "another address");
  assert.ok(!carries("https://shop.example/page?id=42", "", values));
});
