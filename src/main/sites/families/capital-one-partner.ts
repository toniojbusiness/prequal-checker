import { choice, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { PrequalAdapter } from "../../adapters/types";

/**
 * "Would you like to add an authorized user to your account now?" (radios named AUTHORIZED_USER,
 * "Yes, I'll add one now" or no), which the site requires: no, as adding one takes another
 * person's details.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "authorizedUser", ask: [/authori[sz]ed[ _]user/i], controls: ["radio"], answer: () => choice(/^no\b/i) }];

/**
 * The partner pages have a required "Paperless communications and statements - By clicking the
 * checkbox, I certify that I have read and ..." box (ELECTRONIC_COMMUNICATIONS_DISCLOSURE), which the
 * global paperless question ticks. The app keeps its steps side by side in the page and shows one,
 * so the box is read from the first step on, past the window's right edge, where no scroll brings
 * it into view and no mouse click reaches it: it is ticked with its own click() when it shows
 * unticked, which Capital One's form hears as any tick. Says whether it ticked it.
 */
const TICK_DISCLOSURE = `(() => {
  const box = document.getElementById("ELECTRONIC_COMMUNICATIONS_DISCLOSURE");
  if (!box || box.type !== "checkbox" || box.checked || box.disabled) return false;
  box.click();
  return box.checked;
})()`;

/**
 * Capital One's partner card pre-approvals ("Check My Eligibility" from capitalone.com/credit-cards/),
 * one page per card under capitalone.com/apply/partner/<partner>/uns/preapprove/, each reading "See
 * if you're pre-approved for a [card] with no impact to your credit score". Each runs Capital One's
 * own pre-approval app, the steps capital-one.ts fills: an optional first question to skip, then
 * about 8 numbered steps with Next, ending at "Check my eligibility". `path` is the page's address
 * after /apply/partner/, its query included; `phrases` adds a page's own soft-pull wording.
 */
export function capitalOnePartnerPrequal(id: string, name: string, path: string, phrases: string[] = []): PrequalAdapter {
  return {
    id,
    name,
    startUrl: `https://www.capitalone.com/apply/partner/${path}`,
    allowedDomains: ["capitalone.com"],
    softPullPhrases: ["no impact to your credit score", "no impact on your credit score", "no harm to your credit score", "won't impact your credit score", ...phrases],
    fill: (ctx) =>
      fillSteps(ctx, {
        next: /^next$/i,
        skip: /^skip question$/i,
        submit: /check my eligibility|see my offers|^see if i['’]m pre-?approved$|submit/i,
        maxSteps: 16,
        questions: QUESTIONS,
        // Ticked as the global paperless question would tick it, where no click reaches it.
        beforePage: async ({ cdp, log }) => {
          if (await cdp.evaluate<boolean>(TICK_DISCLOSURE)) log("Ticked the paperless communications disclosure");
        },
      }),
  };
}
