import { AccountLimit } from "../../adapters/kit/accountLimit";
import { declineCookies } from "../../adapters/kit/cookieBanner";
import { leave, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** The sign-up form every Koala brand's /sign-up page draws: the one holding its terms box. */
const FORM = "form:has(input#terms_and_conditions)";

/**
 * Koala's limit on new accounts across its brands, from one computer: its "Too many attempts"
 * answer to "Join" is the platform's, not the brand's (codeQuota.ts KNOWN_LIMITS.koala). An older
 * app's runs leave its brands an hour after it says so (kit/accountLimit.ts).
 */
const LIMIT = new AccountLimit("Koala", { refusals: 2, restMs: 60 * 60_000, says: /\btoo many attempts\b/i });

/** Its middle name, where the brand shows the box, is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "middleName", ask: [/^middle name\b/, /\bmiddle_name\b/], controls: ["text"], answer: () => leave() }];

/**
 * A restaurant's free rewards and ordering account on Koala (Chowly's ordering and loyalty
 * platform), which serves each brand's own site at www.<brand domain>, its sign-ups taken by
 * api.koala.io. Each brand keeps its own accounts. Its /sign-up page is one form: first and last
 * name, an optional middle name (left empty), the email, a phone (its note consents to order and
 * loyalty texts; no code is texted) and a password, with a required terms box ("By signing up, I
 * accept the Terms and Conditions and Privacy Policy of <brand>"), ticked by its own box; "Join"
 * makes the account. A cookie banner is declined. Koala limits sign-ups across its brands: after 5
 * from one computer it answers "Too many attempts, please wait about an hour" (LIMIT), so a YOLO
 * run makes about 4 an hour and sets the others aside until it may make more. So the app keeps
 * four Koala brands and no more (the owner's rule, December 2026: 158 others were removed, as a
 * run waited an hour for every 4 of them): docs/adding-a-site.md, rule 11.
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
      LIMIT.before(ctx);
      await ctx.cdp.waitFor(`${FORM} input#password`, 30_000);
      await declineCookies(ctx.cdp, { timeoutMs: 3000 });
      // Its label is mostly links to the terms and the policy, so a click on it can open one
      // instead (Eltana's): its own box is ticked here.
      await ctx.cdp.evaluate(`(() => { const box = document.querySelector("input#terms_and_conditions"); if (box && !box.checked) box.click(); })()`);
      // One page, so there is never a button to advance with.
      const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /^join$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2, createRefused: (said) => LIMIT.refused(ctx, said) });
      if (outcome === "submitted") LIMIT.made();
      return outcome;
    },
  };
}
