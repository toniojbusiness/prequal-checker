import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The display name, shown on product reviews, is the profile's first name. */
const QUESTIONS: SiteQuestion[] = [{ id: "displayName", ask: [/^display name\b/], controls: ["text"], answer: (p) => text(p.firstName) }];

/**
 * LDSBookstore.com (scriptures, books, art and gifts), on Cart.com (AmeriCommerce): register.aspx
 * asks first and last name, the email, a display name and the password twice, with a mailing-list
 * box the site ticks (unticked); "Continue" creates the account. The page's one ASP.NET form also
 * holds the header's sign-in and newsletter boxes, so only the register part is filled.
 */
export default {
  kind: "signup",
  id: "ldsbookstore-signup",
  name: "LDSBookstore.com",
  startUrl: "https://ldsbookstore.com/store/register.aspx",
  allowedDomains: ["ldsbookstore.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = ".Register-form";
    await ctx.cdp.waitFor(`${form} #txtPassword2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
