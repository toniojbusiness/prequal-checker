import { waitForBox } from "../adapters/kit/signupSteps";
import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * "Primary Sport", a list the form's own check requires ("Primary sport is required") without
 * marking it required, so it was left on its prompt and "Sign up" was refused for every profile
 * that hadn't answered it by hand on an earlier run. It only sets what the training log opens on,
 * and the list has a neutral choice, "Other", which is picked.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "primarySport", ask: [/\bpreferredsport\b/], controls: ["select"], answer: () => choice(/^other$/i) }];

/**
 * The form keeps its "This email address is already associated with an account" notice in the
 * page from the start, folded to no height (class u-max-h-0) until its email check finds an
 * account and unfolds it (u-max-h-20). Folded text still reads as the page's text, so a run took
 * every new email for one that has an account and stopped before "Sign up". While the notice is
 * folded it is kept out of the page's text; unfolded, it reads as the site means it.
 */
const HIDE_FOLDED_NOTICE = `(() => {
  if (document.getElementById("pq-folded-notice")) return;
  const style = document.createElement("style");
  style.id = "pq-folded-notice";
  style.textContent = ".emailInUseMessage.u-max-h-0 { visibility: hidden !important; }";
  document.head.appendChild(style);
})()`;

/**
 * TrainingPeaks (athlete training logs), on its own site: a free athlete account from one form with
 * name, email, primary sport (see QUESTIONS), gender, a username, the password and birthday.
 * "Sign Up" creates it; the 14-day premium trial it offers needs no card.
 */
export default {
  kind: "signup",
  id: "trainingpeaks-signup",
  name: "TrainingPeaks",
  startUrl: "https://home.trainingpeaks.com/signup",
  allowedDomains: ["trainingpeaks.com"],
  category: "fitness",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    await ctx.cdp.evaluate(HIDE_FOLDED_NOTICE);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
