import type { Cdp } from "../cdp";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/** Buttons that would ask Avant for a decision. Only ever stopped on, never clicked. */
const SUBMIT = /qualify|\boffers?\b|check (my|your) rate|^submit/i;

const onPhoneStep = (cdp: Cdp) => cdp.evaluate<boolean>(`location.pathname.startsWith("/member/onboarding/phone")`);

// The Avant credit card (issued by WebBank). Its "See if you qualify" ("Checking if you qualify
// won’t impact your credit score") goes through avant.com/apply/?product_type=credit_card to
// Avant's account onboarding at id.avant.com, the same one its personal loans use:
// 1. "Welcome to Avant! Let’s get started": the phone number and a checkbox consenting to its
//    terms and to calls and texts, which is the user's to tick, then Continue, which texts a
//    verification code. The run fills the number and stops on Continue; the user ticks the
//    consent, clicks Continue and enters the code during the hand-offs.
// 2. Everything after the code (onboarding, then the card application) has not been seen live,
//    so the run fills what it recognises on each page but never clicks: the user moves on with
//    Avant's own buttons. A page offering the decision ("qualify", "offers") is the final step.
export default {
  id: "avant",
  name: "Avant",
  startUrl: "https://www.avant.com/credit-card/",
  allowedDomains: ["avant.com"],
  // The card page shows both, with curly apostrophes.
  softPullPhrases: ["won’t impact your credit score", "won't impact your credit score", "won’t affect your credit score"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^see if you qualify$/i);
    // Onboarding first lands on /member/onboarding?visitorToken=..., then routes to its step.
    await ctx.cdp.waitUntil(`location.hostname === "id.avant.com" && !/^\\/member\\/onboarding\\/?$/.test(location.pathname)`, 30_000, "Avant's application");
    if (await onPhoneStep(ctx.cdp)) {
      // Continue counts as the page's final button, so the run fills the number and stops on it.
      const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, maxSteps: 1 });
      if (outcome !== "final-step") return outcome;
      await ctx.handOff(
        (await onPhoneStep(ctx.cdp))
          ? "Click Avant's Continue: it texts a verification code to your phone. Enter the code, and once the page after it shows, click Continue in the sidebar."
          : "Enter the code Avant texted you, and once the page after it shows, click Continue in the sidebar.",
      );
    }
    return fillSteps(ctx, {
      // Never clicks: these pages haven't been checked, so Avant's buttons are the user's.
      next: /(?!)/,
      submit: SUBMIT,
      maxSteps: 12,
    });
  },
} satisfies PrequalAdapter;
