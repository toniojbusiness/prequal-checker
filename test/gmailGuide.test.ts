import assert from "node:assert/strict";
import { test } from "node:test";
import { backStep, canGoBack, canGoNext, GUIDE_STEPS, GUIDE_TROUBLESHOOTING, LAST_STEP, nextStep, stepIndex, stepOnStatus } from "../src/renderer/gmailGuide";
import { cleanPasted, clientIdProblem, clientSecretProblem, GMAIL_GUIDE_LINKS, gmailGuideUrl, NO_GMAIL } from "../src/shared/gmailClient";
import type { GmailStatus } from "../src/shared/types";

const none: GmailStatus = NO_GMAIL;
const saved: GmailStatus = { ...none, clientId: "123456789012-abc123def456.apps.googleusercontent.com" };
const connecting: GmailStatus = { ...saved, connecting: true };
const connected: GmailStatus = { ...saved, connected: true, account: "sam@gmail.com" };

const ID = "123456789012-abc123def456ghi789jkl012mno345pq.apps.googleusercontent.com";
const SECRET = "GOCSPX-AbCdEfGhIjKlMnOpQrStUvWxYz12";

test("the guide goes welcome, Google Cloud's five pages, paste, connect, done", () => {
  assert.deepEqual(
    GUIDE_STEPS.map((step) => step.id),
    ["welcome", "project", "gmailApi", "consentScreen", "testUsers", "scopes", "newClient", "client", "connect", "done"],
  );
  assert.equal(LAST_STEP, GUIDE_STEPS.length - 1);
});

test("Next walks the instruction steps freely, and Back returns, but not before the first", () => {
  let step = 0;
  while (GUIDE_STEPS[step]!.id !== "client") step = nextStep(step, none);
  assert.equal(step, stepIndex("client"));
  assert.equal(backStep(0, none), 0);
  assert.equal(canGoBack(0, none), false);
  assert.equal(backStep(step, none), step - 1);
});

test("Next leaves the paste step only once a client is saved", () => {
  const paste = stepIndex("client");
  assert.equal(canGoNext(paste, none), false);
  assert.equal(nextStep(paste, none), paste);
  assert.equal(nextStep(paste, saved), stepIndex("connect"));
});

test("Next leaves the connect step only once Gmail is connected, and done is the end", () => {
  const connect = stepIndex("connect");
  assert.equal(nextStep(connect, saved), connect);
  assert.equal(nextStep(connect, connecting), connect);
  assert.equal(nextStep(connect, connected), stepIndex("done"));
  assert.equal(canGoNext(LAST_STEP, connected), false);
  assert.equal(nextStep(LAST_STEP, connected), LAST_STEP);
});

test("Back waits while a sign-in is open in the browser", () => {
  const connect = stepIndex("connect");
  assert.equal(canGoBack(connect, connecting), false);
  assert.equal(backStep(connect, connecting), connect);
  assert.equal(backStep(connect, saved), stepIndex("client"));
});

test("a finished sign-in moves the connect step on to done, and no other step", () => {
  assert.equal(stepOnStatus(stepIndex("connect"), connected), stepIndex("done"));
  assert.equal(stepOnStatus(stepIndex("connect"), connecting), stepIndex("connect"));
  assert.equal(stepOnStatus(stepIndex("connect"), saved), stepIndex("connect"));
  assert.equal(stepOnStatus(stepIndex("scopes"), connected), stepIndex("scopes"));
  // Connected to a Gmail that isn't the profile's address: the connect step says so, and stays.
  assert.equal(stepOnStatus(stepIndex("connect"), { ...connected, address: "sam.jr@gmail.com", mismatch: true }), stepIndex("connect"));
});

test("each step from making the project to pasting its client opens its own Google page", () => {
  for (const id of ["project", "gmailApi", "consentScreen", "testUsers", "scopes", "newClient", "client"] as const) {
    assert.ok(GUIDE_STEPS[stepIndex(id)]!.link, `${id} has a link`);
  }
  assert.equal(GUIDE_STEPS[stepIndex("client")]!.link!.name, "clients");
});

test("the guide says one Google account, one app for every profile's Gmail, each profile connecting its own, and the 7 days", () => {
  const welcome = GUIDE_STEPS[stepIndex("welcome")]!.todo.join(" ");
  assert.match(welcome, /one Google account/);
  assert.match(welcome, /One app serves all your profiles/);
  assert.match(welcome, /then connect each profile's own Gmail/);
  assert.match(GUIDE_STEPS[stepIndex("testUsers")]!.title, /each profile's Gmail/);
  assert.match(GUIDE_STEPS[stepIndex("done")]!.todo.join(" "), /7 days after connecting.*Reconnect Gmail/);
  assert.match(GUIDE_TROUBLESHOOTING[0]!.fix, /isn't a test user/);
});

test("every link the guide shows is one the main process opens", () => {
  const links = [...GUIDE_STEPS.flatMap((step) => (step.link ? [step.link] : [])), ...GUIDE_TROUBLESHOOTING.flatMap((item) => (item.link ? [item.link] : []))];
  assert.ok(links.length >= 6);
  for (const link of links) assert.equal(gmailGuideUrl(link.name), GMAIL_GUIDE_LINKS[link.name]);
  for (const url of Object.values(GMAIL_GUIDE_LINKS)) assert.match(url, /^https:\/\/(console\.cloud|myaccount)\.google\.com\//);
});

test("nothing but the guide's own names opens a page", () => {
  for (const name of ["https://example.com", "toString", "__proto__", "constructor", "", 1, null, undefined, { newProject: 1 }]) {
    assert.equal(gmailGuideUrl(name), null, String(name));
  }
});

test("a client ID copied whole passes, with spaces and quotes around it dropped", () => {
  assert.equal(clientIdProblem(ID), null);
  assert.equal(clientIdProblem(`  "${ID}"\n`), null);
  assert.equal(cleanPasted(`  '${ID}' `), ID);
});

test("a client ID's mistakes are each said plainly", () => {
  assert.match(clientIdProblem("")!, /Paste the client ID/);
  assert.match(clientIdProblem("   ")!, /Paste the client ID/);
  assert.match(clientIdProblem(SECRET)!, /looks like the client secret/);
  assert.match(clientIdProblem("1234 5678.apps.googleusercontent.com")!, /no spaces/);
  assert.match(clientIdProblem("123456789012-abc123def456")!, /ends in \.apps\.googleusercontent\.com/);
  assert.match(clientIdProblem("abc.apps.googleusercontent.com")!, /isn't a whole client ID/);
  assert.match(clientIdProblem("-abc.apps.googleusercontent.com")!, /isn't a whole client ID/);
});

test("a client secret copied whole passes, today's and older ones", () => {
  assert.equal(clientSecretProblem(SECRET, false), null);
  assert.equal(clientSecretProblem(` ${SECRET} `, false), null);
  assert.equal(clientSecretProblem("aB3dE5gH7jK9mN1pQ3sT5vX7", false), null);
});

test("a client secret may be left empty only to keep the saved one", () => {
  assert.match(clientSecretProblem("", false)!, /Paste the client secret too/);
  assert.equal(clientSecretProblem("", true), null);
});

test("a client secret's mistakes are each said plainly", () => {
  assert.match(clientSecretProblem(ID, false)!, /looks like the client ID/);
  assert.match(clientSecretProblem("GOCSPX-abc def", false)!, /no spaces/);
  assert.match(clientSecretProblem("GOCSPX-abc", false)!, /isn't a whole client secret/);
});
