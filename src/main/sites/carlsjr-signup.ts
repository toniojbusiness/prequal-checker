import { withPasswordRule } from "../adapters/kit/password";
import { check, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule, in its own words: at least 8 characters with an uppercase and a lowercase letter, a number and a special character. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/**
 * The form's boxes are Ionic inputs whose labels the scan doesn't read, so the first ones are
 * known by their ids, in the form's order: first name, last name, email, phone (the ZIP box has
 * its own label), then the password twice.
 */
const QUESTIONS: SiteQuestion[] = [
  { ...globalQuestion("firstName"), ask: [/^ion-input-0\b/] },
  { ...globalQuestion("lastName"), ask: [/^ion-input-1\b/] },
  { ...globalQuestion("email"), ask: [/^ion-input-2\b/] },
  { ...globalQuestion("phone"), ask: [/^ion-input-3\b/] },
  { ...globalQuestion("accountPassword"), ask: [/^ion-input-[45]\b/] },
  // "By creating an account, you agree to the My Rewards™ Terms and Conditions. ...", a box of its own.
  { id: "termsAgreement", ask: [/^by creating an account, you agree to the my rewards\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * "Sign Up" is an <ion-button>, whose own <button> sits in its shadow root and shows the host's
 * text through a slot, so the button reads as empty. The host is marked as the button it is.
 */
const MARK_SUBMIT = `(() => {
  const host = [...document.querySelectorAll("ion-button")].find((b) => /^sign up$/i.test(b.textContent.trim()));
  if (host) { host.setAttribute("role", "button"); host.setAttribute("aria-label", "Sign Up"); }
})()`;

/**
 * Carl's Jr. (My Rewards), on its own ordering site, order.carlsjr.com. Its sign-up page is one
 * form: first and last name, email, ZIP, phone, the password twice, an optional birthday, an
 * emails box and an order-texts box (unticked if the site ticks them) and a box agreeing to the
 * My Rewards terms, which is ticked (see QUESTIONS). "Sign Up" (see MARK_SUBMIT) creates the account; the "Sign up with" social
 * buttons are never clicked.
 */
export default {
  kind: "signup",
  id: "carlsjr-signup",
  name: "Carl's Jr.",
  startUrl: "https://order.carlsjr.com/account/signup",
  allowedDomains: ["carlsjr.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="ion-input-0"]', 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Carl's Jr. takes only passwords of at least 8 characters with an uppercase and a lowercase letter, a number and a special character");
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^sign up$/i,
      signUp: true,
      questions: QUESTIONS,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(MARK_SUBMIT);
      },
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
