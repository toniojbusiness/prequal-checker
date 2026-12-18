import { clickLink } from "../../adapters/kit/links";
import { leave, missingHandOff, QUESTIONS as GLOBAL, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { PrequalAdapter } from "../../adapters/types";

/** A global question's own answer, for a box only this site's wording names. */
const globalAnswer = (id: string): SiteQuestion["answer"] => GLOBAL.find((q) => q.id === id)!.answer;

/**
 * The street box is a lookup with no label, only its id and "Start typing full address", answered
 * as the global street question would; and "I have read the Online Services E-sign Disclosure and
 * Consent. I agree and consent to the use of ..." is the global terms agreement.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "addressLine1", ask: [/whatisyourcurrentaddress|start typing (your )?full address/i], controls: ["text"], answer: globalAnswer("addressLine1") },
  // Typed key by key in fill: its mask keeps the digits only from keystrokes.
  { id: "ssn", ask: [/social security number or tax id/i], controls: ["text"], answer: () => leave() },
  { id: "termsAgreement", ask: [/online services e-?sign disclosure/i], controls: ["checkbox"], answer: globalAnswer("termsAgreement") },
];

/**
 * Marks the "Check My Rate" link of the product whose card on the page reads `product` (the page
 * has one such link a product, all reading the same), so it can be clicked by name: its card is
 * the nearest box around it that holds no other such link. Gives the link's own query, which names
 * the product's form, or "" while it isn't found.
 */
const markLink = (product: RegExp) => `(() => {
  const links = [...document.querySelectorAll("a")].filter(a => /^check my rate$/i.test((a.innerText || "").trim()) && a.getClientRects().length > 0);
  const re = new RegExp(${JSON.stringify(product.source)}, ${JSON.stringify(product.flags)});
  for (const a of links) {
    let card = a.parentElement;
    while (card && card.parentElement && links.filter(l => card.parentElement.contains(l)).length === 1) card = card.parentElement;
    if (card && re.test(card.innerText || "")) { a.setAttribute("title", "Check my rate for this product"); return a.search || a.href; }
  }
  return "";
})()`;

/**
 * First Tech Federal Credit Union's "Check my rate" for one of its loans
 * (firsttechfed.com/borrow/check-my-rate: "Checking your rate will not affect your credit
 * score."): the fixed-rate personal loan, new auto loans and used auto loans, each with its own
 * "Check My Rate" link, the one whose card reads `product`. All run on First Tech's own SmartForm
 * application platform (ft360.firsttechfed.com), whose pages first show Akamai's "Challenge
 * Validation", a check that clears itself in a browser. Membership is joined within the
 * application, through a participating organization. One page, titled "Check My Rate": name, date
 * of birth, SSN (a mask that keeps only typed keys, so it is typed here), the address lookup,
 * email, and the E-sign consent, under "This inquiry will not impact your credit score. You
 * consent to a soft credit inquiry", ending at its Submit.
 */
export function firstTechRateCheck(id: string, name: string, product: RegExp): PrequalAdapter {
  return {
    id,
    name,
    startUrl: "https://www.firsttechfed.com/borrow/check-my-rate",
    allowedDomains: ["firsttechfed.com"],
    softPullPhrases: ["checking your rate will not affect your credit score"],
    async fill(ctx) {
      await ctx.cdp.waitUntil(markLink(product), 20_000, `First Tech's "Check My Rate" link for ${name}`);
      ctx.log(`Opening its "Check My Rate" form ${await ctx.cdp.evaluate<string>(markLink(product))}`);
      await clickLink(ctx.cdp, /^check my rate for this product$/i);
      await ctx.cdp.waitUntil(`location.hostname === "ft360.firsttechfed.com" && document.title !== "Challenge Validation" && !!document.querySelector("input, select")`, 45_000, "First Tech's rate check form");
      if (ctx.profile.ssn) {
        await ctx.cdp.click("#ssnNoDashes-visible");
        await ctx.cdp.typeKeys(ctx.profile.ssn.replace(/\D/g, ""), 80);
      } else await ctx.handOff(missingHandOff(["ssn"]));
      return fillSteps(ctx, {
        // One page, so there is never a button to advance with.
        next: /(?!)/,
        submit: /^submit$/i,
        maxSteps: 10,
        questions: QUESTIONS,
      });
    },
  };
}
