import { Resolver } from "node:dns/promises";
import { domainToASCII } from "node:url";

/**
 * Whether a new account's email can be one (docs/aws-architecture.md, "Signing in"): no code is
 * emailed at sign-up, so the address is checked instead, before Cognito makes the account. Its
 * shape (a plain address, RFC 5321's limits), then its domain: one that exists and takes email, by
 * its MX records, or with none, its A or AAAA ones (RFC 5321's implicit MX), and not a "null MX"
 * (RFC 7505), which says it takes none. The address itself is never asked about, nor written down.
 */

/**
 * Why the address can't be an account's: its shape; no such domain; a domain that takes no email;
 * or DNS didn't answer in time, so it couldn't be told (asking again soon may pass).
 */
export type EmailProblem = "email_syntax" | "email_no_domain" | "email_no_mail" | "email_unchecked";

/** What each EmailProblem says, as Cognito passes it to the app (which shows its own words for the code in brackets). */
export const PROBLEM_MESSAGES: Record<EmailProblem, string> = {
  email_syntax: "[email_syntax] That isn't a valid email address.",
  email_no_domain: "[email_no_domain] That email's domain doesn't exist.",
  email_no_mail: "[email_no_mail] That email's domain doesn't take email.",
  email_unchecked: "[email_unchecked] That email's domain couldn't be checked just now. Try again in a minute.",
};

/** A local part as RFC 5322's dot-atom allows (no quoted strings or comments, which no customer types). */
const LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
/** A domain's label: letters, digits and hyphens, not at either end. */
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** A top-level domain: letters, or an internationalized one's ASCII form. */
const TOP = /^([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * The domain of `email` in its ASCII form (an internationalized one's punycode), to look up, or
 * null where the address isn't of a plain shape: one @, a local part of at most 64 characters, a
 * domain of two labels or more, and 254 characters in all.
 */
export function domainOf(email: string): string | null {
  if (email.length > 254) return null;
  const at = email.lastIndexOf("@");
  if (at < 1 || email.indexOf("@") !== at) return null;
  const local = email.slice(0, at);
  if (local.length > 64 || !LOCAL.test(local)) return null;
  const domain = domainToASCII(email.slice(at + 1).toLowerCase());
  if (!domain || domain.length > 253) return null;
  const labels = domain.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label)) || !TOP.test(labels[labels.length - 1] as string)) return null;
  return domain;
}

/** What DNS is asked through: Node's resolver, or a test's stand-in. */
export interface Dns {
  resolveMx(domain: string): Promise<{ exchange: string; priority: number }[]>;
  resolve4(domain: string): Promise<string[]>;
  resolve6(domain: string): Promise<string[]>;
}

/** DNS's answer to one question: records, none of that kind (the name exists), no such name, or no answer. */
type Lookup<T> = { found: T[] } | { none: "no_data" | "no_name" | "no_answer" };

async function lookup<T>(ask: () => Promise<T[]>): Promise<Lookup<T>> {
  try {
    const found = await ask();
    return found.length ? { found } : { none: "no_data" };
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ENODATA") return { none: "no_data" };
    if (code === "ENOTFOUND") return { none: "no_name" };
    return { none: "no_answer" };
  }
}

/**
 * Why `domain` can't be an account's email domain, or null where it takes email. Its MX, A and
 * AAAA records are asked for at once, so the answer comes within the resolver's own timeout,
 * well inside the 5 seconds Cognito gives the trigger.
 */
export async function domainProblem(domain: string, dns: Dns): Promise<Exclude<EmailProblem, "email_syntax"> | null> {
  const [mx, a, aaaa] = await Promise.all([lookup(() => dns.resolveMx(domain)), lookup(() => dns.resolve4(domain)), lookup(() => dns.resolve6(domain))]);
  if ("found" in mx) {
    // A null MX (RFC 7505): one record whose exchange is the root, which says the domain takes no email.
    const exchanges = mx.found.map((record) => record.exchange.replace(/\.$/, ""));
    return exchanges.some(Boolean) ? null : "email_no_mail";
  }
  if ("found" in a || "found" in aaaa) return null;
  if (mx.none === "no_name") return "email_no_domain";
  // The domain exists with no MX: no address records either takes no email, unless one went unanswered.
  if (mx.none === "no_answer" || a.none === "no_answer" || aaaa.none === "no_answer") return "email_unchecked";
  return "email_no_mail";
}

/** Why `email` can't be an account's, or null where it can. */
export async function emailProblem(email: string, dns: Dns): Promise<EmailProblem | null> {
  const domain = domainOf(email.trim());
  return domain ? domainProblem(domain, dns) : "email_syntax";
}

/** The resolver the trigger asks: a second a try, two tries, so it answers well within Cognito's 5 seconds. */
export function systemDns(): Dns {
  return new Resolver({ timeout: 1000, tries: 2 });
}
