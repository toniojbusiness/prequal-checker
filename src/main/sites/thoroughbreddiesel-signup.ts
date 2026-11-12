import { clickIfShown } from "../adapters/kit/popups";
import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The newsletter choice the site sets to "Yes" is answered "No, I would not like to receive updates ...". */
const QUESTIONS: SiteQuestion[] = [{ id: "newsletterChoice", ask: [/newsletter/], controls: ["radio"], answer: () => choice(/^no\b/i) }];

/**
 * Thoroughbred Diesel (diesel truck performance parts, Winchester, Kentucky), on its own ASP.NET
 * site: /my-account/register asks the email and the password twice, a billing address (first and
 * last name, address, country, city, state, ZIP and phone; company, second line and region left
 * empty), with "Same as Billing Address" ticked by the site for shipping, and a newsletter Yes or
 * No choice, answered No; "Register" creates the account. The page's one form also holds the
 * header's truck finder and the footer's newsletter box, left alone.
 */
export default {
  kind: "signup",
  id: "thoroughbreddiesel-signup",
  name: "Thoroughbred Diesel",
  startUrl: "https://www.thoroughbreddiesel.com/my-account/register/",
  allowedDomains: ["thoroughbreddiesel.com"],
  category: "retail-tools",
  async fill(ctx) {
    await ctx.cdp.waitFor("#CT_Main_0_txtConfirmPassword", 30_000);
    // One page, so there is never a button to advance with. Its Omnisend offer pop-up ("Sign Up
    // For Early VIP Access") opens over the form a few seconds in, and is closed.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^register$/i,
      signUp: true,
      form: "form#main",
      maxSteps: 2,
      questions: QUESTIONS,
      beforePage: async ({ cdp }) => {
        await clickIfShown(cdp, '[class*="omnisend-form"][class$="-close-action"]', 6000);
      },
    });
  },
} satisfies SignupAdapter;
