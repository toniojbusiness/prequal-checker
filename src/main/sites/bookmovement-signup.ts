import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The "Name" box (landing_fname) takes the first name. */
const QUESTIONS: SiteQuestion[] = [{ id: "firstName", ask: [/\blanding_fname\b/, /^name$/], controls: ["text"], answer: (p) => text(p.firstName) }];

/**
 * BookMovement (the book-club community), on its own PHP site: /sign_up asks a name, the email and
 * a password; "Get instant access" creates the free account.
 */
export default {
  kind: "signup",
  id: "bookmovement-signup",
  name: "BookMovement",
  startUrl: "https://www.bookmovement.com/sign_up",
  allowedDomains: ["bookmovement.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#landing_page";
    await ctx.cdp.waitFor(`${form} #landing_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^get\s+instant\s+access$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
