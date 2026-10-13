import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "extra_info" box is a hidden trap for bots, never filled. */
const QUESTIONS: SiteQuestion[] = [{ id: "extraInfoTrap", ask: [/\bextra_info\b/], controls: ["text"], answer: () => leave() }];

/**
 * Fernish (furniture rental), on its own site: first and last name, email and one password;
 * "Create account" makes the free account (renting is per order).
 */
export default {
  kind: "signup",
  id: "fernish-signup",
  name: "Fernish",
  startUrl: "https://fernish.com/users/sign_up",
  allowedDomains: ["fernish.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form#new_user";
    await ctx.cdp.waitFor(`${form} input#user_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
