import { leave, text, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** Its "Ship To Name" (the profile's full name) and its optional shipping instructions and student ID (left empty). */
const QUESTIONS: SiteQuestion[] = [
  { id: "fullName", ask: [/^ship to name\b/], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) },
  { id: "shippingInstructions", ask: [/^shipping instructions\b/], controls: ["text"], answer: () => leave() },
  { id: "studentId", ask: [/\bstud(ent)? ?id\b/], controls: ["text"], answer: () => leave() },
];

/**
 * A college store on Total Computing Solutions' webstore, each on the school's domain with its own
 * accounts: /register asks a username (the profile's), a password twice, the email, first and last
 * name and a phone, a "Keep me updated on sales" box (left unticked), a billing address and a
 * shipping address (the same one, with the full name as "Ship To Name"); "Register" creates the
 * account. Its "Check Availability" button for the username is never pressed.
 */
export function tcsWebstoreSignup(id: string, name: string, startUrl: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [new URL(startUrl).hostname.split(".").slice(-2).join(".")],
    category: "retail-general",
    async fill(ctx) {
      const form = 'form[action="/register"]';
      await ctx.cdp.waitFor(`${form} #ConfirmPassword`, 30_000);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}
