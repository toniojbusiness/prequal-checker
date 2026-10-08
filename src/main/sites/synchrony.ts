import type { Cdp } from "../cdp";
import { classify } from "../adapters/questions";
import { clickButton, fillSteps, scanPage } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

const SUBMIT = /^see if i pre-?qualify$/i;

/** Whether the page asks for the last 4 of the SSN, as the first page does once rendered. */
async function onLookupPage(cdp: Cdp, timeoutMs = 15_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  do {
    if ((await scanPage(cdp)).fields.some((f) => classify(f)?.id === "ssnLast4")) return true;
    await cdp.sleep(300);
  } while (Date.now() < deadline);
  return false;
}

// Synchrony's own cards (the Synchrony Premier World Mastercard) prequalify on the same
// platform as its store cards: synchrony.com's "See if you prequalify" opens this page.
// 1. "Let's begin by finding your info": the last 4 of the SSN and a mobile number, then
//    CONTINUE. Synchrony texts that number, and the user follows the text during a hand-off.
// 2. One page, partly prefilled from the phone lookup: name, home address (City & State in
//    one box), housing, phone and its type, an optional alternate phone, email twice, SSN,
//    date of birth and annual net income, then "SEE IF I PREQUALIFY", which the run never
//    clicks. Its lender-sharing disclosure checkbox comes ticked and is left as it is.
// The first page's "I don't have a mobile phone number" link skips the text, but that is the
// user's statement to make, so a profile whose number isn't a mobile hands the page over.
// What the text asks for has not been seen, so the run never fills or clicks anything there.
export default {
  id: "synchrony",
  name: "Synchrony",
  startUrl: "https://apply.syf.com/eapply/eapply.action?clientCode=SYFMCPREM&Prequal=Y",
  allowedDomains: ["syf.com"],
  testRunSideEffect: "texts a code to your phone",
  // The first on page 1, the second on the form.
  softPullPhrases: ["no impact to your credit bureau score", "prequalifying does not impact your credit"],
  async fill(ctx) {
    if (await onLookupPage(ctx.cdp)) {
      if (ctx.profile.phoneType !== "mobile") {
        await ctx.handOff(
          `Synchrony texts a mobile number to prefill its form. Enter yours with the last 4 of your SSN and click CONTINUE, or choose "I don't have a mobile phone number". Once its form shows, click Continue in the sidebar.`,
        );
      } else {
        // Fills the last 4 and the mobile number. CONTINUE counts as this page's final button
        // so the run stops on it, and is clicked here, knowing it only starts the text.
        const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, maxSteps: 1 });
        if (outcome !== "final-step") return outcome;
        await clickButton(ctx.cdp, /^continue$/i);
        let movedOn = true;
        try {
          await ctx.cdp.waitUntil(`!document.querySelector('[name="applyVTO.applicantVO.last4SSNDapply"]')`, 30_000, "the next page");
        } catch (err) {
          if (!(err instanceof Error && err.message.startsWith("Timed out"))) throw err;
          movedOn = false;
        }
        if (!movedOn) {
          await ctx.handOff("Synchrony didn't move on from its first page. Fix anything it highlighted and click CONTINUE; once its form shows, click Continue in the sidebar.");
        } else if (!(await scanPage(ctx.cdp)).buttons.some((b) => SUBMIT.test(b.text))) {
          await ctx.handOff("Synchrony has texted your mobile. Follow the text's steps in the panel; once its form shows, click Continue in the sidebar.");
        }
      }
    }
    return fillSteps(ctx, {
      next: /^continue$/i,
      submit: SUBMIT,
      maxSteps: 4,
    });
  },
} satisfies PrequalAdapter;
