import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password box takes 5 to 50 characters. */
const PASSWORD_RULE = /^.{5,50}$/;

/** Its "Age-Relationship" box is a hidden trap for bots, never filled. */
const QUESTIONS: SiteQuestion[] = [{ id: "ageRelationshipTrap", ask: [/\bage-relationship\b/], controls: ["text"], answer: () => leave() }];

/** Contrado (custom printed products), on its own site: the name in one box, email and one password; "Sign-up" makes the account. */
export default {
  kind: "signup",
  id: "contrado-signup",
  name: "Contrado",
  startUrl: "https://www.contrado.com/estore/account/signup",
  allowedDomains: ["contrado.com"],
  category: "retail-print",
  async fill(ctx) {
    const form = 'form[action*="/estore/account/signup"]';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Contrado takes only passwords of 5 to 50 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^sign-up$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
