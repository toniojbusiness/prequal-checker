import assert from "node:assert/strict";
import { test } from "node:test";
import type { PreSignUpTriggerEvent } from "aws-lambda";
import { preSignUpHandler } from "../src/handlers/preSignUp.ts";
import { type Dns, domainOf, domainProblem, emailProblem, PROBLEM_MESSAGES } from "../src/lib/emailCheck.ts";
import { logger } from "../src/lib/log.ts";

// A new account's email, checked as it signs up (docs/aws-architecture.md, "Signing in"): its
// shape, then its domain's DNS, as Cognito's pre sign-up trigger asks, which confirms the account.

/** DNS as a test says it: each record kind of each domain found, absent, or an error's code. */
function dns(answers: Record<string, { mx?: string[] | string; a?: string[] | string; aaaa?: string[] | string }>): Dns & { asked: string[] } {
  const asked: string[] = [];
  const answer = async <T>(domain: string, kind: "mx" | "a" | "aaaa", records: (found: string[]) => T[]): Promise<T[]> => {
    asked.push(`${kind} ${domain}`);
    const given = answers[domain];
    if (!given) throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    const value = given[kind];
    if (value === undefined) throw Object.assign(new Error("no data"), { code: "ENODATA" });
    if (typeof value === "string") throw Object.assign(new Error(value), { code: value });
    return records(value);
  };
  return {
    asked,
    resolveMx: (domain) => answer(domain, "mx", (found) => found.map((exchange, priority) => ({ exchange, priority }))),
    resolve4: (domain) => answer(domain, "a", (found) => found),
    resolve6: (domain) => answer(domain, "aaaa", (found) => found),
  };
}

const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });

test("an address's shape: one @, a dot-atom local part, a domain of LDH labels with a top-level one, and RFC 5321's lengths", () => {
  for (const good of ["sam@example.com", "sam.o'neil+prequal@mail.example.co.uk", "x@a.io", "SAM@EXAMPLE.COM", "s_m-1@sub-domain.example.org"]) assert.ok(domainOf(good), good);
  assert.equal(domainOf("Sam@Example.COM"), "example.com");
  assert.equal(domainOf("sam@bücher.de"), "xn--bcher-kva.de", "an internationalized domain is looked up by its ASCII form");
  for (const bad of [
    "",
    "sam",
    "sam@",
    "@example.com",
    "sam@@example.com",
    "sam@example",
    "sam@example.c",
    "sam@example.123",
    "sam@-example.com",
    "sam@example-.com",
    "sam@exa_mple.com",
    "sam@example..com",
    ".sam@example.com",
    "sam.@example.com",
    "s..am@example.com",
    "sam smith@example.com",
    '"sam"@example.com',
    "sam@example.com.",
    "sam@[127.0.0.1]",
    `${"s".repeat(65)}@example.com`,
    `sam@${"a".repeat(64)}.com`,
    `${"s".repeat(64)}@${"d".repeat(63)}.${"d".repeat(63)}.${"d".repeat(63)}.com`,
  ]) {
    assert.equal(domainOf(bad), null, bad);
  }
});

test("a domain takes email by its MX records, or with none, its A or AAAA ones; a null MX, none at all, or no such domain doesn't", async () => {
  const lookups = dns({
    "example.com": { mx: ["mx1.example.com", "mx2.example.com"] },
    "a-only.example": { a: ["192.0.2.1"] },
    "aaaa-only.example": { aaaa: ["2001:db8::1"] },
    "null-mx.example": { mx: [""], a: ["192.0.2.1"] },
    "null-mx-dot.example": { mx: ["."] },
    "nothing.example": {},
  });
  assert.equal(await domainProblem("example.com", lookups), null);
  assert.equal(await domainProblem("a-only.example", lookups), null, "RFC 5321's implicit MX");
  assert.equal(await domainProblem("aaaa-only.example", lookups), null);
  assert.equal(await domainProblem("null-mx.example", lookups), "email_no_mail", "RFC 7505: it says it takes none, whatever its A records");
  assert.equal(await domainProblem("null-mx-dot.example", lookups), "email_no_mail");
  assert.equal(await domainProblem("nothing.example", lookups), "email_no_mail");
  assert.equal(await domainProblem("no-such-domain.example", lookups), "email_no_domain");
  // The three are asked at once, so the answer comes within one timeout.
  assert.deepEqual(lookups.asked.slice(0, 3), ["mx example.com", "a example.com", "aaaa example.com"]);
});

test("DNS that doesn't answer is said so, rather than taken as no email: asking again may pass", async () => {
  const lookups = dns({
    "slow.example": { mx: "ETIMEOUT", a: "ETIMEOUT", aaaa: "ETIMEOUT" },
    "broken.example": { mx: "ESERVFAIL" },
    "half.example": { a: "ETIMEOUT" },
    "found-anyway.example": { mx: "ETIMEOUT", a: ["192.0.2.1"] },
  });
  assert.equal(await domainProblem("slow.example", lookups), "email_unchecked");
  assert.equal(await domainProblem("broken.example", lookups), "email_unchecked");
  assert.equal(await domainProblem("half.example", lookups), "email_unchecked", "no MX, and an A lookup unanswered");
  assert.equal(await domainProblem("found-anyway.example", lookups), null, "an address record found is enough");
});

test("an address of the wrong shape is refused before DNS is asked", async () => {
  const lookups = dns({});
  assert.equal(await emailProblem("not an email", lookups), "email_syntax");
  assert.deepEqual(lookups.asked, []);
  assert.equal(await emailProblem("  sam@example.com ", dns({ "example.com": { mx: ["mx.example.com"] } })), null, "trimmed, as the app sends it");
});

/** A pre sign-up event, as Cognito sends one. */
function signUp(email: string, triggerSource: PreSignUpTriggerEvent["triggerSource"] = "PreSignUp_SignUp"): PreSignUpTriggerEvent {
  return {
    version: "1",
    region: "us-east-1",
    userPoolId: "us-east-1_pool",
    userName: "u",
    callerContext: { awsSdkVersion: "x", clientId: "c" },
    triggerSource,
    request: { userAttributes: { email } },
    response: { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false },
  };
}

test("the trigger confirms an account whose email passes, with its email verified, and refuses one that doesn't with its code and words, never logging the address", async () => {
  const lines: unknown[] = [];
  const log = logger({ info: (line) => void lines.push(line), warn: () => undefined, error: () => undefined });
  const trigger = preSignUpHandler(() => dns({ "example.com": { mx: ["mx.example.com"] }, "nomail.example": { a: "ENODATA" } }), log);
  const passed = await trigger(signUp("sam@example.com"));
  assert.deepEqual(passed.response, { autoConfirmUser: true, autoVerifyEmail: true, autoVerifyPhone: false });
  for (const [email, problem] of [
    ["sam@example", "email_syntax"],
    ["sam@nomail.example", "email_no_mail"],
    ["sam@gone.example", "email_no_domain"],
  ] as const) {
    await assert.rejects(trigger(signUp(email)), (err: Error) => err.message === PROBLEM_MESSAGES[problem] && err.message.startsWith(`[${problem}] `));
  }
  assert.ok(!JSON.stringify(lines).includes("@"), "no address is logged");
  assert.deepEqual(
    lines.map((line) => (line as { reason?: string }).reason ?? (line as { event: string }).event),
    ["sign-up confirmed", "email_syntax", "email_no_mail", "email_no_domain"],
  );
});

test("the trigger leaves accounts an administrator makes as they are, asking nothing", async () => {
  const lookups = dns({});
  const trigger = preSignUpHandler(() => lookups, quiet);
  for (const source of ["PreSignUp_AdminCreateUser", "PreSignUp_ExternalProvider"] as const) {
    const event = await trigger(signUp("not even an email", source));
    assert.deepEqual(event.response, { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false });
  }
  assert.deepEqual(lookups.asked, []);
});
