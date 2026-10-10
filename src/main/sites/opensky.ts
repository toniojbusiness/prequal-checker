import type { Cdp } from "../cdp";
import { fillSteps, scanPage } from "../adapters/stepFiller";
import type { PrequalAdapter, AdapterContext } from "../adapters/types";

/** The application's final button, on its Terms and Conditions page. Never clicked. */
const SUBMIT = /^submit application$/i;
/** Buttons that only move on to the next page: "Next" on most, "Looks Good" on ID Confirm. */
const NEXT = /^(next|looks good)$/i;

/**
 * Basic info (at the start URL, /Secured/Apply), where the user picks how the verification code
 * is sent ("How should we verify your account?", named otpMethod), and the code's own page.
 */
const ON_CODE_PAGE = `!!document.querySelector('select[name="otpMethod"]') || /^\\/otp-check/i.test(location.pathname)`;
/**
 * The security deposit: its amount ("credit line"), whether and how to fund it now (a debit
 * card or bank details). Those are the user's to give, so the run never fills these pages,
 * nor any page with a card number, expiry, CVV, routing or account number box.
 */
const ON_DEPOSIT_PAGE = `/^\\/(credit-line|fund)/i.test(location.pathname) || [...document.querySelectorAll("input, select")].some(el =>
  el.getClientRects().length > 0 && /card.?(num|no)|cc-(number|exp|csc)|cvv|cvc|expir|routing|account.?(num|no)|deposit/i.test([el.name, el.id, el.autocomplete, el.placeholder, el.labels?.[0]?.innerText].join(" ")))`;

/**
 * Page-side: on Basic info, picks "Email" for "How should we verify your account?" (otpMethod),
 * as a person does; true once it shows. False where it isn't there or lists no email choice.
 */
const PICK_EMAIL = `(() => {
  const el = [...document.querySelectorAll('select[name="otpMethod"]')].find(s => s.getClientRects().length > 0);
  const option = el && [...el.options].find(o => o.value && /e-?mail/i.test(o.text + " " + o.value));
  if (!option) return false;
  el.focus();
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, option.value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.blur();
  return el.value === option.value;
})()`;

const path = (cdp: Cdp) => cdp.evaluate<string>("location.pathname");

/** Clicks the page's enabled NEXT button and waits for another page; false if it can't. */
async function advance(ctx: AdapterContext, from: string): Promise<boolean> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const button = (await scanPage(ctx.cdp)).buttons.find((b) => !b.disabled && NEXT.test(b.text));
    if (button) {
      await ctx.cdp.click(`[data-pq-id="${button.pqId}"]`);
      try {
        await ctx.cdp.waitUntil(`location.pathname !== ${JSON.stringify(from)}`, 20_000, "the next page");
        return true;
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("Timed out")) return false;
        throw err;
      }
    }
    await ctx.cdp.sleep(300);
  }
  return false;
}

// OpenSky (Capital Bank) has no prequalification: its Secured Visa is a plain application
// that says "No credit check to apply." Added at the user's request as a prequal-kind site:
// the run fills the application and stops on its final "Submit Application", never clicking it.
// app.openskycc.com is one app, a page per step ("1 of 9"):
//  Basic info, at the start URL: name, email, mobile number, an optional consent to marketing
//    texts and emails (left alone), and "How should we verify your account?" (text or email).
//    Its Next sends a code (/otp-check): the run picks email and clicks Next, and Gmail types
//    the code from the email (see PrequalAdapter.emailed), else the user enters it.
//  Then, as the app's own code lays them out (not yet seen live, being past the code):
//  /get-options (income, housing payment), /credit-line-options (the deposit, which is the
//  credit line), /identity-verification (date of birth, SSN), /id-confirm ("Looks Good"),
//  /mailing-address, /funding-source (fund today with a debit card, or later), and
//  /terms-and-conditions, ending at "Submit Application". "Submit Application" appears nowhere
//  else in the app, and every other step moves on with "Next" or "Looks Good".
// The deposit and funding pages go to the user untouched: no payment or bank details are typed.
export default {
  id: "opensky",
  name: "OpenSky (application, no credit check)",
  startUrl: "https://app.openskycc.com/Secured/Apply",
  allowedDomains: ["openskycc.com"],
  softPullPhrases: ["no credit check to apply"],
  // From its own domain: no OpenSky email has been seen yet.
  emailed: { from: ["openskycc.com"] },
  async fill(ctx) {
    for (let pass = 0; pass < 24; pass++) {
      const at = await path(ctx.cdp);
      if (await ctx.cdp.evaluate<boolean>(ON_DEPOSIT_PAGE)) {
        await ctx.handOff(
          "OpenSky is asking about your security deposit (how much, and whether to fund it now). Choose it yourself and enter any payment details in the panel; once its next page shows, click Continue in the sidebar.",
        );
        continue;
      }
      // Fills this page. Next counts as its final button so the run stops on it, and is
      // clicked below, except where the code is sent and on the real final step.
      const outcome = await fillSteps(ctx, { next: /(?!)/, submit: new RegExp(`${NEXT.source}|${SUBMIT.source}`, "i"), maxSteps: 1 });
      if (outcome !== "final-step") return outcome;
      if ((await scanPage(ctx.cdp)).buttons.some((b) => SUBMIT.test(b.text))) return "final-step";
      // The code goes by email where Gmail can read it: "Email" is chosen, and Next sends it.
      if (await ctx.cdp.evaluate<boolean>(PICK_EMAIL)) {
        ctx.log("Chose to get OpenSky's code by email");
        if (await advance(ctx, at)) continue;
      }
      // Gmail typed the code: its Next sends it in.
      if (ctx.email?.typedAt && (await ctx.cdp.evaluate<boolean>(ON_CODE_PAGE)) && (await advance(ctx, at))) continue;
      if (await ctx.cdp.evaluate<boolean>(ON_CODE_PAGE)) {
        await ctx.handOff(
          `OpenSky verifies you with a code. Under "How should we verify your account?" choose text or email, click Next, and enter the code it sends. Once its next page shows, click Continue in the sidebar.`,
        );
        continue;
      }
      if (!(await advance(ctx, at))) {
        await ctx.handOff("OpenSky didn't move on. Fix anything it highlighted and click Next in the panel; once its next page shows, click Continue in the sidebar.");
      }
    }
    throw new Error("OpenSky had more pages than expected; stopping");
  },
} satisfies PrequalAdapter;
