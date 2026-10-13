import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "extra_info" box is a hidden trap for bots, never filled. */
const QUESTIONS: SiteQuestion[] = [{ id: "extraInfoTrap", ask: [/\bextra_info\b/], controls: ["text"], answer: () => leave() }];

/**
 * Fernish (furniture rental), on its own site: first and last name, email and one password;
 * "Create account" makes the free account (renting is per order), signs the browser in and opens
 * the home page. A browser already signed in is sent from the sign-up page to the home page too: an
 * account made before this run.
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
    await ctx.cdp.waitUntil(`location.pathname === "/" || !!document.querySelector(${JSON.stringify(`${form} input#user_password`)})`, 30_000, "the sign-up form");
    if (await ctx.cdp.evaluate<boolean>('location.pathname === "/"')) {
      ctx.log("Fernish already has this browser signed in to an account");
      return "existing-account";
    }
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
