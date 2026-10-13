import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="dateOfBirth"])';

/** Its Women / Men choice, two radios of their own names: the profile's gender's one. */
const QUESTIONS: SiteQuestion[] = [
  { id: "genderMen", ask: [/^men \| .*\bman\b/], controls: ["radio"], answer: (p) => (p.gender === "male" ? choice(/^men$/i) : leave()) },
  { id: "genderWomen", ask: [/^women \| .*\bwoman\b/], controls: ["radio"], answer: (p) => (p.gender === "female" ? choice(/^women$/i) : leave()) },
];

/**
 * YOOX (MYOOX), its US store: its register page (name, email, password, Women or Men, date of
 * birth); "REGISTER" creates the account. Its personal-data marketing box is left unticked.
 */
export default {
  kind: "signup",
  id: "yoox-signup",
  name: "YOOX",
  startUrl: "https://www.yoox.com/us/myoox/register",
  allowedDomains: ["yoox.com"],
  category: "retail-apparel",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
