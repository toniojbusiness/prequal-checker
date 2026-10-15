import { leave, missingHandOff, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/** The date of birth's three boxes (all named dateOfBirth) are typed here, so the filler leaves them. */
const QUESTIONS: SiteQuestion[] = [{ id: "dateOfBirthBoxes", ask: [/^(month|day|year) field\b/i], controls: ["text"], answer: () => leave() }];

// Credit One Bank's card pre-qualification ("Pre-Qualify for a Credit Card: See If You Have An
// Offer. Find out with no impact to your credit"): one form with the name, mailing address,
// email, Social Security number and date of birth, ending at "See Card Offers", the soft pull,
// which only a YOLO run clicks, and only where the page says it is one. The date of birth is
// three masked boxes (month, day, year) that take only keystrokes, clicked and typed here.
export default {
  id: "credit-one",
  name: "Credit One Bank",
  startUrl: "https://www.creditonebank.com/pre-qualification/data-entry",
  allowedDomains: ["creditonebank.com"],
  softPullPhrases: ["no impact to your credit"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="dateOfBirth"]', 30_000);
    // The boxes are left to the filler, which leaves them: without a date of birth, they are the user's.
    if (!ctx.profile.dateOfBirth) await ctx.handOff(missingHandOff(["dateOfBirth"]));
    const [y, m, d] = ctx.profile.dateOfBirth.split("-");
    if (y && m && d) {
      for (const [i, part] of [m, d, y].entries()) {
        await ctx.cdp.clickNth('input[name="dateOfBirth"]', i);
        await ctx.cdp.typeKeys(part, 60);
      }
    }
    return fillSteps(ctx, {
      next: /^(next|continue)$/i,
      submit: /^see card offers$/i,
      questions: QUESTIONS,
      maxSteps: 4,
    });
  },
} satisfies PrequalAdapter;
