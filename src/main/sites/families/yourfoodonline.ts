import { declineCookies } from "../../adapters/kit/cookieBanner";
import { text, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** The register form every YourFoodOnline restaurant's /register page draws. */
const FORM = "form#register-form";

/** Its first-name box is labelled only by its placeholder, "Your Name *", beside "Your Last Name". */
const QUESTIONS: SiteQuestion[] = [{ id: "firstName", ask: [/^your name\b/], controls: ["text"], answer: (p) => text(p.firstName) }];

/**
 * A restaurant's free online-ordering account on YourFoodOnline (town.club), which serves each
 * restaurant's own site: its privacy dialog is answered "Necessary only"; its register page asks
 * the first and last name, email and the password twice; "Register" makes the account. `host` is
 * the site's host as it serves the page (with or without www).
 */
export function yourFoodOnlineSignup(id: string, name: string, host: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://${host}/register`,
    allowedDomains: [host.replace(/^www\./, "")],
    category: "dining",
    async fill(ctx) {
      await ctx.cdp.waitFor(`${FORM} input#password_confirmation`, 30_000);
      await declineCookies(ctx.cdp, { reject: /^necessary only$/i });
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}
