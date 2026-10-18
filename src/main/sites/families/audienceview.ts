import { check, choice, leave, type SiteQuestion } from "../../adapters/questions";
import type { NamePrefix } from "../../../shared/types";
import { waitForBox } from "../../adapters/kit/signupSteps";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** The options the profile's title can be, as a venue's Title list spells them. */
const TITLES: Partial<Record<NamePrefix, RegExp>> = { mr: /^mr\.$/i, ms: /^ms\.$/i, mrs: /^mrs\.$/i, dr: /^dr\.$/i };

/**
 * A venue's "No, please do not send me ..." and "Don't email me offers ..." boxes say no to its
 * marketing by being ticked, so they are ticked. A Title list some venues require (The Grand's,
 * Hale Centre's) is labelled for a box id it doesn't have ("ca-title::0" for "ca-title"), so it
 * is known by its name and answered with the profile's title. A venue with an address search
 * (Cleveland Play House's) keeps its street, city and ZIP hidden until "OR ADD IT MANUALLY" is
 * chosen; the search box itself is left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "namePrefix", ask: [/::contacts::[^|]*::title\b/], controls: ["select"], answer: (p) => (p.namePrefix && TITLES[p.namePrefix] ? choice(TITLES[p.namePrefix]!) : null) },
  { id: "addressSearch", ask: [/\bcombined_address_name\b/], controls: ["text"], answer: () => leave() },
  { id: "noMarketing", ask: [/^no,? please do not (send|contact|email|mail)\b/, /^don'?t (call|email|mail|share)\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * A venue's AudienceView Unlimited box office, on its own ticket host with its own customer list
 * (so one account per venue): /online/createAccount.asp asks the name, the venue's phones, the
 * email, a street address, city, state, country and ZIP, and the password twice (9 or more
 * characters), with contact preference boxes. Its `doWork::WScustomer::insert` button ("Continue",
 * or "Proceed to Checkout" or "Continue to Checkout" at some venues) saves the account, with an
 * empty cart, so nothing is bought. `questions` are a venue's own, checked before these.
 */
export function audienceviewSignup(id: string, name: string, host: string, domain: string, submit = /^continue$/i, questions: SiteQuestion[] = []): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://${host}/online/createAccount.asp`,
    allowedDomains: [domain],
    category: "entertainment",
    async fill(ctx) {
      await waitForBox(ctx, /e-?mail/i);
      await ctx.cdp.evaluate(`(() => { const manual = document.querySelector("input#swiftCompleteButton"); if (manual && manual.offsetParent) manual.click(); })()`);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit, signUp: true, maxSteps: 2, questions: [...questions, ...QUESTIONS] });
    },
  };
}
