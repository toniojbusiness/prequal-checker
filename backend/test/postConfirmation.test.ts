import type { PostConfirmationTriggerEvent } from "aws-lambda";
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedAccount } from "../src/lib/accountCheck.ts";
import { callerOf, signedOutRefusal } from "../src/lib/caller.ts";
import { json, route } from "../src/lib/http.ts";
import { logger } from "../src/lib/log.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { postConfirmationHandler } from "../src/handlers/postConfirmation.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

const RESET = new Date("2026-10-15T07:00:00Z");
const seconds = (iso: string) => Date.parse(iso) / 1000;
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");

/** Cognito's event for `triggerSource`, of the user `sub`. */
function confirmation(triggerSource: PostConfirmationTriggerEvent["triggerSource"], sub = "user-123"): PostConfirmationTriggerEvent {
  return {
    version: "1", region: "us-east-1", userPoolId: "us-east-1_Example1", userName: sub, triggerSource,
    callerContext: { awsSdkVersion: "aws-sdk-unknown-unknown", clientId: "client" },
    request: { userAttributes: { sub, email: "sam@example.com" } },
    response: {},
  };
}

/** The log's lines, kept. */
function lines() {
  const kept: Array<{ level: string; event: string; [field: string]: unknown }> = [];
  const sink = (level: string) => (line: { event: string }) => void kept.push({ level, ...line });
  return { kept, log: logger({ info: sink("info"), warn: sink("warn"), error: sink("error") }) };
}

test("a forgotten password reset signs the user out everywhere and records when, for the backend to refuse older tokens", async () => {
  const { accounts } = memoryAccounts();
  await accounts.acceptTerms("user-123", { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  const signedOut: string[] = [];
  const { kept, log } = lines();
  const handler = postConfirmationHandler(() => accounts, { everywhere: async (pool, user) => void signedOut.push(`${pool} ${user}`) }, { now: () => RESET, log });
  const event = confirmation("PostConfirmation_ConfirmForgotPassword");
  assert.equal(await handler(event), event, "Cognito is answered with its own event");
  assert.deepEqual(signedOut, ["us-east-1_Example1 user-123"]);
  assert.equal((await accounts.account("user-123"))?.signedOutAt, "2026-10-15T07:00:00Z");
  assert.deepEqual(kept.map((l) => [l.level, l.event]), [["info", "password reset: every computer signed out"]]);
});

test("a sign-up's confirmation is left as it is, and a failure never fails the reset (its password is changed whatever)", async () => {
  const { accounts } = memoryAccounts();
  const signedOut: string[] = [];
  const handler = postConfirmationHandler(() => accounts, { everywhere: async (_pool, user) => void signedOut.push(user) }, { now: () => RESET });
  await handler(confirmation("PostConfirmation_ConfirmSignUp"));
  assert.deepEqual(signedOut, []);
  const { kept, log } = lines();
  const failing = postConfirmationHandler(() => ({ ...accounts, signOutBefore: async () => Promise.reject(new Error("throttled")) }), { everywhere: async () => Promise.reject(Object.assign(new Error("x"), { name: "TooManyRequestsException" })) }, { now: () => RESET, log });
  await failing(confirmation("PostConfirmation_ConfirmForgotPassword"));
  assert.deepEqual(kept.map((l) => [l.level, l.event, l.error]), [
    ["error", "password reset: global sign-out failed", "TooManyRequestsException"],
    ["error", "password reset: signedOutAt not recorded", "Error"],
  ]);
});

test("an access token issued before the account's password reset is refused, 401 signed_out; one issued after it is taken", async () => {
  const caller = (iat: string | number | undefined) => callerOf(signedIn("GET /devices", { sub: "user-123", token_use: "access", ...(iat === undefined ? {} : { iat }) }));
  const before = caller(String(seconds("2026-10-15T06:59:59Z")));
  assert.ok(!("statusCode" in before) && before.issuedAt === seconds("2026-10-15T06:59:59Z"), "API Gateway's string claim read as a number");
  const account = { signedOutAt: "2026-10-15T07:00:00Z" };
  const refused = signedOutRefusal(account, before as { issuedAt: number });
  assert.equal(refused?.statusCode, 401);
  assert.equal(body(refused!).error, "signed_out");
  assert.equal(signedOutRefusal(account, { issuedAt: seconds("2026-10-15T07:00:01Z") }), null);
  assert.equal(signedOutRefusal({}, { issuedAt: 1 }), null, "an account never reset");
  assert.equal(signedOutRefusal(account, { issuedAt: null }), null, "a token without iat isn't judged by it");
  assert.equal((caller("not a time") as { issuedAt: number | null }).issuedAt, null);

  // Every route that does something checks it first.
  const { accounts } = memoryAccounts();
  await accounts.acceptTerms("user-123", { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  await accounts.signOutBefore("user-123", "2026-10-15T07:00:00Z");
  const handler = route(checkedAccount(() => accounts, () => json(200, {}), { device: "any", now: () => RESET }));
  const old = await handler(signedIn("POST /devices/register", { sub: "user-123", token_use: "access", iat: String(seconds("2026-10-15T06:00:00Z")) }));
  assert.deepEqual([old.statusCode, body(old).error], [401, "signed_out"]);
  const fresh = await handler(signedIn("POST /devices/register", { sub: "user-123", token_use: "access", iat: String(seconds("2026-10-15T07:05:00Z")) }));
  assert.notEqual(fresh.statusCode, 401);
});
