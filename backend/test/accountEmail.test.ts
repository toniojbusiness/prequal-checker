import assert from "node:assert/strict";
import { test } from "node:test";
import { accountEmailHandler, type AccountEmailOptions, type EmailChanges, emailChangesFromEnvironment } from "../src/lib/accountEmail.ts";
import type { Dns } from "../src/lib/emailCheck.ts";
import { logger } from "../src/lib/log.ts";
import { memoryAccounts } from "./accounts.ts";
import { fakeProvider } from "./billingFakes.ts";
import { signedIn } from "./events.ts";

const USER = "user-123";
const NOW = new Date("2026-10-28T12:00:00Z");
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
/** A domain that takes email, and one that doesn't exist. */
const nowhere = (domain: string) => {
  if (domain === "nowhere.example") throw Object.assign(new Error("no such name"), { code: "ENOTFOUND" });
};
const dns: Dns = {
  async resolveMx(domain) {
    nowhere(domain);
    return [{ exchange: `mx.${domain}`, priority: 10 }];
  },
  async resolve4(domain) {
    nowhere(domain);
    return ["192.0.2.10"];
  },
  async resolve6(domain) {
    nowhere(domain);
    return [];
  },
};

/** Cognito's user pool in memory: each user's email, and what's pending for it with its code, as keepOriginal keeps them. */
function fakePool(emails: Record<string, string> = { [USER]: "old@example.com", "user-other": "taken@example.com" }) {
  const users = new Map(Object.entries(emails));
  const pending = new Map<string, { email: string; code: string }>();
  const calls: Array<{ call: string; [field: string]: unknown }> = [];
  let codes = 0;
  /** The fake's access tokens are "token-of-<user>". */
  const userOf = (token: string) => {
    const user = token.replace(/^token-of-/, "");
    if (!users.has(user)) throw Object.assign(new Error("Invalid Access Token"), { name: "NotAuthorizedException" });
    return user;
  };
  const failing: { start?: string } = {};
  const changes: EmailChanges = {
    async ownerOf(email) {
      return [...users.entries()].find(([, value]) => value === email.toLowerCase())?.[0] ?? null;
    },
    async verifiedEmail(username) {
      return users.get(username) ?? null;
    },
    async start(token, email) {
      calls.push({ call: "start", token, email });
      if (failing.start) throw Object.assign(new Error("refused"), { name: failing.start });
      // Each start emails a new code, and the one before no longer works.
      pending.set(userOf(token), { email, code: String(++codes).padStart(6, "0") });
      return `${email[0]}***@${email.split("@")[1]?.[0]}***`;
    },
    async confirm(token, code) {
      calls.push({ call: "confirm", token, code });
      const user = userOf(token);
      const waiting = pending.get(user);
      if (!waiting || waiting.code !== code) throw Object.assign(new Error("Invalid verification code provided"), { name: "CodeMismatchException" });
      if ([...users.entries()].some(([other, email]) => other !== user && email === waiting.email)) throw Object.assign(new Error("An account with the given email already exists."), { name: "AliasExistsException" });
      users.set(user, waiting.email);
      pending.delete(user);
    },
  };
  return { changes, users, pending, calls, failing };
}

function setup(more: AccountEmailOptions = {}) {
  const memory = memoryAccounts();
  const pool = fakePool();
  const stripe = fakeProvider();
  const handler = accountEmailHandler(() => memory.accounts, { now: () => NOW, changes: () => pool.changes, provider: () => stripe.provider, dns: () => dns, log: quiet, ...more });
  /** A request with the access token of a sign-in that proved the password `minutesAgo` minutes before NOW. */
  const ask = (sent: unknown, minutesAgo = 1, headers: Record<string, string> = { authorization: `Bearer token-of-${USER}` }) =>
    handler(signedIn("POST /account/email", { sub: USER, username: USER, token_use: "access", iat: seconds(NOW) - 60, auth_time: seconds(NOW) - minutesAgo * 60 }, { body: JSON.stringify(sent), headers }));
  return { memory, pool, stripe, ask };
}

test("POST /account/email: a new address is checked and its code emailed there, with Cognito's call made with the caller's own token; the old address is sent nothing", async () => {
  const { pool, ask } = setup();
  const response = await ask({ email: " New@Example.com " });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), { sentTo: "n***@e***" });
  assert.deepEqual(pool.calls, [{ call: "start", token: `token-of-${USER}`, email: "new@example.com" }]);
  assert.equal(pool.users.get(USER), "old@example.com", "the old address signs in until the code is entered");
});

test("POST /account/email: the code entered makes the new address the account's, and its Stripe customer's", async () => {
  const { memory, pool, stripe, ask } = setup();
  memory.put(`USER#${USER}`, "ACCOUNT", { providerCustomerId: "cus_1" });
  const customer = await stripe.provider.createCustomer({ userId: USER, email: "old@example.com" });
  assert.equal(customer, "cus_1");
  await ask({ email: "new@example.com" });
  const confirmed = await ask({ code: " 000 001 " }, 30);
  assert.equal(confirmed.statusCode, 200, "the code needs no recent sign-in: it proves the mailbox");
  assert.deepEqual(body(confirmed), { email: "new@example.com", billing: "updated" });
  assert.equal(pool.users.get(USER), "new@example.com");
  assert.deepEqual(stripe.calls.filter((c) => c.call === "updateCustomerEmail"), [{ call: "updateCustomerEmail", customerId: "cus_1", email: "new@example.com" }]);
});

test("POST /account/email: an account with no Stripe customer has nothing to update there", async () => {
  const { stripe, ask } = setup();
  await ask({ email: "new@example.com" });
  assert.deepEqual(body(await ask({ code: "000001" })), { email: "new@example.com", billing: "none" });
  assert.deepEqual(stripe.calls, []);
});

test("POST /account/email: Stripe not answering leaves the change made, its billing pending, and {} sets Stripe's email later", async () => {
  const { memory, pool, stripe, ask } = setup();
  memory.put(`USER#${USER}`, "ACCOUNT", { providerCustomerId: "cus_1" });
  await ask({ email: "new@example.com" });
  stripe.failing.add("updateCustomerEmail");
  const confirmed = await ask({ code: "000001" });
  assert.equal(confirmed.statusCode, 200);
  assert.deepEqual(body(confirmed), { email: "new@example.com", billing: "pending" });
  assert.equal(pool.users.get(USER), "new@example.com");
  stripe.failing.delete("updateCustomerEmail");
  const synced = await ask({}, 60);
  assert.deepEqual(body(synced), { email: "new@example.com", billing: "updated" });
  assert.deepEqual(stripe.calls.filter((c) => c.call === "updateCustomerEmail").map((c) => c.email), ["new@example.com", "new@example.com"]);
});

test("POST /account/email: a code sent again replaces the one before, which no longer works", async () => {
  const { pool, ask } = setup();
  await ask({ email: "new@example.com" });
  await ask({ email: "new@example.com" });
  const old = await ask({ code: "000001" });
  assert.equal(old.statusCode, 400);
  assert.equal(body(old).error, "code_mismatch");
  assert.equal(pool.users.get(USER), "old@example.com");
  assert.equal((await ask({ code: "000002" })).statusCode, 200);
  assert.equal(pool.users.get(USER), "new@example.com");
});

test("POST /account/email: another account's address is refused before any code is emailed, and the account's own is unchanged", async () => {
  const { pool, ask } = setup();
  const taken = await ask({ email: "Taken@example.com" });
  assert.equal(taken.statusCode, 409);
  assert.equal(body(taken).error, "email_taken");
  const same = await ask({ email: "old@example.com" });
  assert.equal(same.statusCode, 409);
  assert.equal(body(same).error, "email_unchanged");
  assert.deepEqual(pool.calls, [], "nothing emailed");
});

test("POST /account/email: an address taken while its code was on the way is refused as the code is entered", async () => {
  const { pool, ask } = setup();
  await ask({ email: "new@example.com" });
  pool.users.set("user-other", "new@example.com");
  const confirmed = await ask({ code: "000001" });
  assert.equal(confirmed.statusCode, 409);
  assert.equal(body(confirmed).error, "email_taken");
  assert.equal(pool.users.get(USER), "old@example.com");
});

test("POST /account/email: a new address needs a sign-in that proved the password in the last 5 minutes", async () => {
  const { pool, ask } = setup();
  const stale = await ask({ email: "new@example.com" }, 6);
  assert.equal(stale.statusCode, 403);
  assert.deepEqual(body(stale).error, "recent_sign_in_required");
  assert.equal(body(stale).maxAgeMinutes, 5);
  assert.deepEqual(pool.calls, []);
});

test("POST /account/email: an address of the wrong shape, or whose domain takes no email, is refused as a sign-up's is", async () => {
  const { pool, ask } = setup();
  for (const [email, error] of [["not an address", "email_syntax"], ["someone@nowhere.example", "email_no_domain"], [42, "email_syntax"]] as const) {
    const response = await ask({ email });
    assert.equal(response.statusCode, 400, String(email));
    assert.equal(body(response).error, error, String(email));
  }
  assert.deepEqual(pool.calls, []);
});

test("POST /account/email: Cognito's refusals are answered in the route's words, and a code of the wrong shape is a bad request", async () => {
  const { pool, ask } = setup();
  pool.failing.start = "LimitExceededException";
  const limited = await ask({ email: "new@example.com" });
  assert.equal(limited.statusCode, 429);
  assert.equal(body(limited).error, "too_many_attempts");
  pool.failing.start = "CodeDeliveryFailureException";
  assert.equal(body(await ask({ email: "new@example.com" })).error, "code_not_sent");
  const short = await ask({ code: "123" });
  assert.equal(short.statusCode, 400);
  assert.equal(body(short).error, "bad_request");
  assert.equal(body(await ask({ nonsense: true })).error, "bad_request");
});

test("POST /account/email: refused for an account deleted, a sign-in a password reset ended, a computer removed, and with no token to pass on", async () => {
  const deleted = setup();
  deleted.memory.put(`USER#${USER}`, "ACCOUNT", { deletedAt: "2026-10-28T11:00:00Z" });
  assert.equal(body(await deleted.ask({ email: "new@example.com" })).error, "account_deleted");
  const reset = setup();
  reset.memory.put(`USER#${USER}`, "ACCOUNT", { signedOutAt: "2026-10-28T11:59:30Z" });
  assert.equal(body(await reset.ask({ email: "new@example.com" })).error, "signed_out");
  const removed = setup();
  removed.memory.put(`USER#${USER}`, `DEVICE#0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b`, { installationId: "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", status: "REMOVED" });
  assert.equal(body(await removed.ask({ email: "new@example.com" }, 1, { authorization: `Bearer token-of-${USER}`, "x-installation-id": "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b" })).error, "device_removed");
  const tokenless = setup();
  const response = await tokenless.ask({ email: "new@example.com" }, 1, {});
  assert.equal(response.statusCode, 401);
  for (const ran of [deleted, reset, removed, tokenless]) assert.deepEqual(ran.pool.calls, []);
});

test("The user pool's email changes: the account of an email found by the alias, a verified email read, and the user's own calls made with their access token", async () => {
  const sent: Array<{ name: string; input: Record<string, unknown> }> = [];
  const changes = emailChangesFromEnvironment({ USER_POOL_ID: "us-east-1_pool" }, {
    async send(command) {
      sent.push({ name: command.constructor.name, input: command.input as unknown as Record<string, unknown> });
      if (command.constructor.name === "AdminGetUserCommand") {
        const username = (command.input as { Username: string }).Username;
        if (username === "free@example.com") throw Object.assign(new Error("User does not exist."), { name: "UserNotFoundException" });
        return { Username: "user-other", UserAttributes: [{ Name: "email", Value: "taken@example.com" }, { Name: "email_verified", Value: "true" }] };
      }
      if (command.constructor.name === "UpdateUserAttributesCommand") return { CodeDeliveryDetailsList: [{ AttributeName: "email", DeliveryMedium: "EMAIL", Destination: "n***@e***" }] };
      return {};
    },
  });
  assert.equal(await changes.ownerOf("free@example.com"), null);
  assert.equal(await changes.ownerOf("taken@example.com"), "user-other");
  assert.equal(await changes.verifiedEmail("user-other"), "taken@example.com");
  assert.equal(await changes.start("access-token", "new@example.com"), "n***@e***");
  await changes.confirm("access-token", "123456");
  assert.deepEqual(sent, [
    { name: "AdminGetUserCommand", input: { UserPoolId: "us-east-1_pool", Username: "free@example.com" } },
    { name: "AdminGetUserCommand", input: { UserPoolId: "us-east-1_pool", Username: "taken@example.com" } },
    { name: "AdminGetUserCommand", input: { UserPoolId: "us-east-1_pool", Username: "user-other" } },
    { name: "UpdateUserAttributesCommand", input: { AccessToken: "access-token", UserAttributes: [{ Name: "email", Value: "new@example.com" }] } },
    { name: "VerifyUserAttributeCommand", input: { AccessToken: "access-token", AttributeName: "email", Code: "123456" } },
  ]);
});
