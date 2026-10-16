import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Remember me" box: left as it is. */
const QUESTIONS: SiteQuestion[] = [{ id: "rememberMe", ask: [/\bremember me\b/i], controls: ["checkbox"], answer: () => leave() }];

/**
 * TrainAsONE (an AI running-plan app with a free plan), on its own site: "Registration" asks the
 * email, the password twice and the terms box (ticked); "Register" creates the account. The
 * running-history questions after it are onboarding and left alone.
 */
export default {
  kind: "signup",
  id: "trainasone-signup",
  name: "TrainAsONE",
  startUrl: "https://beta.trainasone.com/register?choice=0&org_key=trainasone",
  allowedDomains: ["trainasone.com"],
  category: "fitness",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="passwordConfirm"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
