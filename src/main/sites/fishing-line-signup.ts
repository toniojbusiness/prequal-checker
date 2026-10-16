import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its one "Name" box: the profile's full name. */
const QUESTIONS: SiteQuestion[] = [{ id: "fullName", ask: [/^(your |full )?name\b/i], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) }];

/**
 * Fishing Line (a fresh fish market with delivery, Lakewood, New Jersey), on its own site: its
 * register form asks the name, the email, the password twice, a phone number (no code is texted)
 * and the terms box (ticked); "Sign Up" creates the free account.
 */
export default {
  kind: "signup",
  id: "fishing-line-signup",
  name: "Fishing Line",
  startUrl: "https://thefishinglinenj.com/register",
  allowedDomains: ["thefishinglinenj.com"],
  category: "retail-food",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password_confirmation"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
