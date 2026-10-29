import { declineCookies } from "../adapters/kit/cookieBanner";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Sign Up For Texts" page's phone: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "textsPhone", ask: [/\bphonenumber\b/], controls: ["text"], answer: () => leave() }];

/**
 * MidwayUSA (shooting, hunting and outdoor gear), its own site: its sign-in page asks the email
 * first ("the email address you'd like to sign in or create a new account with"); "Continue" with
 * a new email asks a password twice, and its "Continue" makes the account and offers "Sign Up For
 * Texts", answered "No Thanks, Continue Shopping". Its cookie notice is answered "Accept & Close",
 * its only choice.
 */
export default {
  kind: "signup",
  id: "midwayusa-signup",
  name: "MidwayUSA",
  startUrl: "https://www.midwayusa.com/account/authentication",
  allowedDomains: ["midwayusa.com", "mwstatic.com"],
  category: "retail-sports",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^accept & close$/i, timeoutMs: 5000 });
    return fillSteps(ctx, {
      next: /^continue$/i,
      nextOnlyAt: /\/account\/authentication$/i,
      submit: /^no thanks, continue shopping$/i,
      createPage: /\/signupfortexts\b/i,
      signUp: true,
      questions: QUESTIONS,
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
