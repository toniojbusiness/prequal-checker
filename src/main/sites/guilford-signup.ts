import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Guilford Press (publisher of psychology, education and self-help books, New York), on its own
 * site: its sign-in page's "Create Account" tab shows the create form, asking the email and a
 * password twice; "Create Account" creates the account. Its cookie banner is answered "Reject".
 */
export default {
  kind: "signup",
  id: "guilford-signup",
  name: "The Guilford Press",
  startUrl: "https://www.guilford.com/sign-in",
  allowedDomains: ["guilford.com"],
  category: "retail-print",
  async fill(ctx) {
    const form = 'form[action="/register"]';
    await declineCookies(ctx.cdp, { reject: /^reject$/i });
    await clickLink(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitFor(`${form} #password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
