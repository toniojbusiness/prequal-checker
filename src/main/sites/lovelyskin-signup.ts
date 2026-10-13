import { declineCookies } from "../adapters/kit/cookieBanner";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="FieldSet.Password"])';

/** Its birth date's three boxes, labelled only Month, Day and Year. */
const BIRTH_DATE: SiteQuestion[] = [
  { id: "birthMonth", ask: [/\bfieldset\.birthmonth\b/], controls: ["text"], answer: (p) => text(p.dateOfBirth.slice(5, 7)) },
  { id: "birthDay", ask: [/\bfieldset\.birthday\b/], controls: ["text"], answer: (p) => text(p.dateOfBirth.slice(8, 10)) },
  { id: "birthYear", ask: [/\bfieldset\.birthyear\b/], controls: ["text"], answer: (p) => text(p.dateOfBirth.slice(0, 4)) },
];

/**
 * LovelySkin (skincare), its own store: its register page (name, email, password, birth month,
 * day and year); "Create Account" creates the account. Its cookie notice is answered "Deny
 * Non-Essential", and its special-offers box is left unticked.
 */
export default {
  kind: "signup",
  id: "lovelyskin-signup",
  name: "LovelySkin",
  startUrl: "https://www.lovelyskin.com/account/register",
  allowedDomains: ["lovelyskin.com"],
  category: "retail-beauty",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^deny non-essential$/i, timeoutMs: 6000 });
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, questions: BIRTH_DATE, maxSteps: 2 });
  },
} satisfies SignupAdapter;
