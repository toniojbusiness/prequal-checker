import { leave, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * JamBase (the live-music and concert guide), on its own WordPress site: "Join / Log In" asks the
 * email first; "Continue" then shows a password step for a known email or, for a new one, "Let's
 * create your account to get started." with first and last name, a password (8 or more characters
 * with a letter and a number) and an optional mobile number, left empty (it is only for
 * notifications opted into). That step's "Continue" creates the account, agreeing to the terms by
 * the click itself. Both steps' buttons read "Continue", so the create step is told by its words.
 */
const CREATE_STEP = /let'?s create your account/i;

const QUESTIONS: SiteQuestion[] = [{ id: "mobileNotifications", ask: [/mobile number/], controls: ["text"], answer: () => leave() }];

export default {
  kind: "signup",
  id: "jambase-signup",
  name: "JamBase",
  startUrl: "https://www.jambase.com/join-login",
  allowedDomains: ["jambase.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, {
      next: /^continue$/i,
      nextOnlyIfText: /^(?![\s\S]*let'?s create your account)/i,
      submit: /^continue$/i,
      submitOnlyIfText: CREATE_STEP,
      signUp: true,
      form: "form.jb-my-jambase-interstitial-modal-form, form#jb-my-jambase-interstitial-modal-form",
      maxSteps: 4,
      questions: QUESTIONS,
    });
  },
} satisfies SignupAdapter;
