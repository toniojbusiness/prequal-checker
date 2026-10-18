import { declineCookies } from "../../adapters/kit/cookieBanner";
import { leave, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** The sign-up form every Koala brand's /sign-up page draws: the one holding its terms box. */
const FORM = "form:has(input#terms_and_conditions)";

/** Its middle name, where the brand shows the box, is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "middleName", ask: [/^middle name\b/, /\bmiddle_name\b/], controls: ["text"], answer: () => leave() }];

/**
 * A restaurant's free rewards and ordering account on Koala (Chowly's ordering and loyalty
 * platform), which serves each brand's own site at www.<brand domain>, its sign-ups taken by
 * api.koala.io. Each brand keeps its own accounts. Its /sign-up page is one form: first and last
 * name, an optional middle name (left empty), the email, a phone (its note consents to order and
 * loyalty texts; no code is texted) and a password, with a required terms box ("By signing up, I
 * accept the Terms and Conditions and Privacy Policy of <brand>"), ticked by its own box; "Join" makes
 * the account. A cookie banner is declined. Koala limits sign-ups across its brands: after a few
 * in a row it answers "Too many attempts — please wait about an hour before trying again.", which
 * goes to the user.
 */
export function koalaSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/sign-up`,
    allowedDomains: [domain, "koala.io"],
    category: "dining",
    async fill(ctx) {
      await ctx.cdp.waitFor(`${FORM} input#password`, 30_000);
      await declineCookies(ctx.cdp, { timeoutMs: 3000 });
      // Its label is mostly links to the terms and the policy, so a click on it can open one
      // instead (Eltana's): its own box is ticked here.
      await ctx.cdp.evaluate(`(() => { const box = document.querySelector("input#terms_and_conditions"); if (box && !box.checked) box.click(); })()`);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^join$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}
