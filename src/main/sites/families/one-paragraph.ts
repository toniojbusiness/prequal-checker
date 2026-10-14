import { text, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** Gravity Forms' Name field labels its two boxes "First" and "Last" alone. */
const QUESTIONS: SiteQuestion[] = [
  { id: "firstName", ask: [/^first\b/], controls: ["text"], answer: (p) => text(p.firstName) },
  { id: "lastName", ask: [/^last\b/], controls: ["text"], answer: (p) => text(p.lastName) },
];

/**
 * A 1 Paragraph, Inc. fiction magazine's free account (Analog, Asimov's, Ellery Queen, Alfred
 * Hitchcock), each its own WordPress site and user list: the account page's Gravity Forms register
 * form asks first and last name, the email (which becomes the username) and the password twice.
 * Its honeypot box ("should be left unchanged") is hidden, so never filled. "Register" creates the
 * account, on that magazine's site alone.
 */
export function oneParagraphSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://${domain}/my-account/`,
    allowedDomains: [domain],
    category: "entertainment",
    async fill(ctx) {
      // Gravity Forms' form posting back to the account page, with the password and its confirmation.
      const form = 'form[id^="gform_"]:has(input[type="password"])';
      await ctx.cdp.waitFor(form, 30_000);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
    },
  };
}
