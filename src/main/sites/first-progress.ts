import { fillSteps, scanPage } from "../adapters/stepFiller";
import type { PrequalAdapter, AdapterContext } from "../adapters/types";

/** Page 1's one required box: a U.S. residency and age certification, the privacy policy, marketing texts and the terms. */
const CERTIFY = "#certify_resident_age";

/**
 * A page asking for the security deposit or how to pay it: a card number, expiry, CVV,
 * routing or account number, or deposit amount box. Those are the user's to give, so the run
 * never fills such a page. (Every page's menu links to "Fund Your Security Deposit", so the
 * page's text can't tell.)
 */
const ON_PAYMENT_PAGE = `[...document.querySelectorAll("input, select")].some(el =>
  el.type !== "hidden" && el.getClientRects().length > 0 &&
  /card.?(num|no)|cc-(number|exp|csc)|cvv|cvc|expir|routing|account.?(num|no)|deposit|payment/i.test([el.name, el.id, el.autocomplete, el.placeholder, el.labels?.[0]?.innerText].join(" ")))`;

/** Ticks page 1's certification for a profile that agrees to terms and to texts; otherwise it is the user's. */
async function certify(ctx: AdapterContext): Promise<void> {
  const ticked = () => ctx.cdp.evaluate<boolean>(`!!document.querySelector(${JSON.stringify(CERTIFY)})?.checked`);
  if (await ticked()) return;
  if (ctx.profile.agreeToTerms === "yes" && ctx.profile.contactConsent === "yes") {
    await ctx.cdp.click(`label[for="certify_resident_age"]`).catch(() => ctx.cdp.click(CERTIFY));
    if (await ticked()) return;
  }
  await ctx.handOff(
    `First Progress needs its box "I certify that I am a U.S. resident over the age of 18 and agree to the First Progress Digital Privacy Policy" ticked. It also agrees to marketing texts and the Terms & Conditions. Tick it if you agree, then click Continue in the sidebar.`,
  );
}

// First Progress (Synovus / Pinnacle Bank) has no prequalification: its Secured Mastercard is a
// plain application, "APPLY IN 4 EASY STEPS!" (Start Application, Continue Application, Review
// Terms and Conditions, Approval & Fund Deposit), under "APPLY WITH NO IMPACT TO YOUR CREDIT!*"
// ("*We may pull a soft inquiry of your credit. Soft inquiries do not impact your credit
// score."). Added at the user's request as a prequal-kind site: the run fills it and never
// clicks its submit.
// Page 1 is the home page itself: name, email twice, home address, phone, the required
// certification box, an optional marketing box (left alone), and a card design (a free one is
// chosen by default), ending at "APPLY NOW", which only moves on to page 2.
// Pages 2 and on haven't been seen yet (a test run stops on page 1's certification unless the
// profile agrees to both terms and texts), so the run fills each from the profile and leaves its
// button to the user, whichever step it is; it never clicks anything past page 1.
export default {
  id: "first-progress",
  name: "First Progress (application, soft pull only)",
  startUrl: "https://www.firstprogress.com/",
  allowedDomains: ["firstprogress.com"],
  softPullPhrases: ["apply with no impact to your credit", "we may pull a soft inquiry of your credit"],
  async fill(ctx) {
    // APPLY NOW counts as page 1's final button so the run stops on it; it is clicked below.
    const first = await fillSteps(ctx, { next: /(?!)/, submit: /^apply now$/i, maxSteps: 1 });
    if (first !== "final-step") return first;
    await certify(ctx);
    const apply = (await scanPage(ctx.cdp)).buttons.find((b) => !b.disabled && /^apply now$/i.test(b.text));
    if (apply) await ctx.cdp.click(`[data-pq-id="${apply.pqId}"]`);
    try {
      await ctx.cdp.waitUntil(`!document.querySelector(${JSON.stringify(CERTIFY)})`, 30_000, "First Progress's next page");
    } catch (err) {
      if (!(err instanceof Error && err.message.startsWith("Timed out"))) throw err;
      await ctx.handOff("First Progress didn't move on from its first page. Fix anything it highlighted and click APPLY NOW; once its next page shows, click Continue in the sidebar.");
    }

    for (let page = 2; page <= 6; page++) {
      if (await ctx.cdp.evaluate<boolean>(ON_PAYMENT_PAGE)) {
        await ctx.handOff(
          "First Progress is asking about your security deposit or how to pay it. Enter that yourself in the panel; if there is more of the application after it, click Continue in the sidebar once it shows.",
        );
        continue;
      }
      // Any button counts as the page's last, so the page is filled and nothing on it is clicked.
      const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /./, maxSteps: 1 });
      if (outcome !== "final-step") return outcome;
      // Taken once filled: the site posts each page back to the same address.
      const filled = (await scanPage(ctx.cdp)).signature;
      await ctx.handOff(
        "This First Progress page is filled from your profile. Check it, then click its button yourself. If that button submits the application, you're done; otherwise, once the next page shows, click Continue in the sidebar.",
      );
      // The same page still showing means the user is done with the run.
      if ((await scanPage(ctx.cdp)).signature === filled) return "final-step";
    }
    return "final-step";
  },
} satisfies PrequalAdapter;
