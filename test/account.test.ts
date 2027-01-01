// The OneProfile account's pieces outside the sign-in itself: the password policy the forms check,
// the terms' config the app links and the backend enforces, and how Cognito's errors are named.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Cognito, CognitoError } from "../src/shared/cognito";
import { agreesToWelcome, documentUrl, TERMS, termsChanges } from "../src/main/api/terms";
import { PASSWORD_POLICY, passwordProblem } from "../src/shared/password";

test("the password policy is the user pool's: 12 characters, both cases, a number and a symbol", () => {
  assert.equal(passwordProblem("Correct-Horse-9-Battery"), null);
  assert.equal(passwordProblem("Abcdefghij1 k"), null, "a space inside counts as a symbol, as Cognito counts it");
  assert.equal(passwordProblem(""), "Enter a password.");
  assert.equal(passwordProblem("Short-1a"), "The password needs at least 12 characters.");
  assert.equal(passwordProblem("alllowercase-1"), "The password needs an upper case letter.");
  assert.equal(passwordProblem("NoNumbersHere!"), "The password needs a number.");
  assert.equal(passwordProblem("NoSymbols1234"), "The password needs a symbol.");
  assert.equal(passwordProblem("short"), "The password needs at least 12 characters, an upper case letter, a number and a symbol.");
  assert.equal(passwordProblem(" Leading-space-1"), "A password can't start or end with a space.");
  assert.match(PASSWORD_POLICY, /12 characters/);
});

test("the terms are config/terms.json's version, and their documents are under the build's downloads URL", () => {
  assert.equal(TERMS.version, "2027-02");
  // What the screen asking for the current version says changed: from 2026-11 all three, from 2026-12 Hard pull and Welcome offers, from 2027-01 Welcome offers alone, a first acceptance nothing.
  assert.deepEqual(termsChanges("2026-11", TERMS.version), ["site-outcomes", "hard-pull", "welcome-offers"]);
  assert.deepEqual(termsChanges("2026-12", TERMS.version), ["hard-pull", "welcome-offers"]);
  assert.deepEqual(termsChanges("2027-01", TERMS.version), ["welcome-offers"]);
  // Welcome offers reads nothing for an account that hasn't accepted the policy that says what it reads.
  assert.deepEqual([null, "2026-12", "2027-01", "2027-02", "2027-03"].map(agreesToWelcome), [false, false, false, true, true]);
  assert.deepEqual(termsChanges(null, TERMS.version), []);
  assert.deepEqual(termsChanges("2026-11", "2026-12"), ["site-outcomes"], "a backend still on 2026-12 asks for no Hard pull");
  const config = { state: "configured", environment: "dev", apiUrl: "https://api.example.com", region: "us-east-1", userPoolId: "us-east-1_Example1", userPoolClientId: "client", downloadsUrl: "https://d1example.cloudfront.net" } as const;
  assert.equal(documentUrl("terms", config), "https://d1example.cloudfront.net/legal/terms-of-service.html");
  assert.equal(documentUrl("privacy", config), "https://d1example.cloudfront.net/legal/privacy-policy.html");
  const { downloadsUrl: _, ...before } = config;
  assert.equal(documentUrl("terms", before), null, "an entry written before the downloads had none");
  assert.equal(documentUrl("terms", { state: "unconfigured", environment: null, reason: "none" }), null);
});

test("the documents published (legal/, scripts/legal.mjs) are the version the backend asks for, at the paths the app links", () => {
  for (const [name, path] of [["terms-of-service", TERMS.documents.termsOfService], ["privacy-policy", TERMS.documents.privacyPolicy]]) {
    const source = readFileSync(`${__dirname}/../legal/${name}.md`, "utf8");
    assert.equal(/^version: (.+)$/m.exec(source)?.[1], TERMS.version, `legal/${name}.md's version`);
    assert.equal(path, `legal/${name}.html`);
  }
});

test("Cognito's errors are named by their exception, however it writes the type, and say nothing of what was sent", async () => {
  const types = ["NotAuthorizedException", "com.amazonaws.cognito.identity.idp.model#CodeMismatchException", "ExpiredCodeException:http://internal.amazon.com/coral/"];
  let next = 0;
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => res.writeHead(400, { "content-type": "application/x-amz-json-1.1" }).end(JSON.stringify({ __type: types[next++], message: "Incorrect username or password." })));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const cognito = new Cognito({ region: "us-east-1", clientId: "client", endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` });
    for (const expected of ["NotAuthorizedException", "CodeMismatchException", "ExpiredCodeException"]) {
      const err = await cognito.confirmForgotPassword("sam@example.com", "123456", "Secret-Password-1").catch((e: unknown) => e);
      assert.ok(err instanceof CognitoError);
      assert.equal(err.code, expected);
      assert.equal(err.detail, "Incorrect username or password.");
      assert.ok(!/Secret-Password|123456|sam@/.test(err.message));
    }
  } finally {
    server.close();
  }
});
