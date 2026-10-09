import { withPasswordRule } from "../adapters/kit/password";
import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule (its scripts' check): 8 to 16 characters with a number, a lowercase
 * and an uppercase letter and a backslash or one of ! @ # $ % ^ ( ) * [ ] { } - _ + ' ` = | : ; "
 * < > & / ?, and no ".", "," or "~".
 */
const PASSWORD_RULE = /^(?=.*[0-9])(?=.*[\\!@#$%^()*[\]{}\-_+'`=|:;"<>&/?])(?=.*[a-z])(?=.*[A-Z])[^~.,]{8,16}$/;

const QUESTIONS: SiteQuestion[] = [
  // "Country*" is labelled with every option it holds, so the global questions read it by its
  // options ("United States of America" reads as the state question). Matched by name instead.
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "country")!, ask: [/\| country$/], controls: ["select"] },
];

/** The email box's check against the members it knows, as the email is typed. */
const EXISTING_ACCOUNT = /\bentered is already in use by a member\b/i;

/**
 * The page keeps a closed slider for each of its pop-ups (password reset, confirm identity, sign
 * in, cancellations), each an empty aria-modal dialog with no height, and the scan takes the
 * last of them on screen for the page's text, which then reads "CANCELLATIONS": the existing
 * member's reply above would never be seen. The closed ones stop being dialogs; an open one has
 * the class "slider-visible".
 */
const UNMARK_CLOSED_SLIDERS = `(() => {
  for (const el of document.querySelectorAll('.slider-container[role="dialog"]:not(.slider-visible)')) {
    el.removeAttribute("role");
    el.removeAttribute("aria-modal");
  }
})()`;

/**
 * The emailed code's six boxes, one per digit, in the open "CONFIRM IDENTITY" slider (each of the
 * page's closed sliders holds a set too). The code is sent once the sixth digit is in.
 */
const CODE_BOXES = ".slider-visible .code-inputs input";

/**
 * Frontier Miles' "Sign up now!" page (booking.flyfrontier.com/FrontierMiles/Register, where the
 * site's "Join now for free" links lead) is one form: email and its confirmation, password and
 * its confirmation, first, optional middle and last name, an optional suffix (left), gender (Male
 * or Female only, so another answer goes to the user), date of birth, phone, country (see
 * QUESTIONS), street, optional second line, city, state and ZIP, all required unless said.
 * "By clicking 'Join Now' you confirm that ... You agree to Frontier Privacy Policy" has no box.
 * "JOIN NOW" (a div with role=button) creates the account; the site then signs the new member
 * in, which asks to confirm the email: "VERIFY YOUR EMAIL. We sent a 6-digit verification code
 * to ...", handed to the user, or typed from Gmail (see CODE_BOXES). The date of birth is a typeable date picker
 * that takes a date only from key presses ("MM/DD/YYYY"), so it is typed key by key before the
 * page is filled. Clarip's cookie bar along the bottom isn't modal and is left; its settings sit
 * in a frame from cdn.clarip.com. DataDome watches the page; no check showed on 4 loads.
 */
export default {
  kind: "signup",
  id: "flyfrontier-signup",
  name: "Frontier Miles",
  startUrl: "https://booking.flyfrontier.com/FrontierMiles/Register",
  allowedDomains: ["flyfrontier.com"],
  testRunSideEffect: "emails a 6-digit code to confirm the email once the account is created",
  emailed: { from: ["flyfrontier.com"] },
  async fill(ctx) {
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Frontier takes only passwords of 8 to 16 characters with a number, an uppercase and a lowercase letter and a special character, and no \".\", \",\" or \"~\"");
    const [year, month, day] = ctx.profile.dateOfBirth.split("-");
    const birthDate = year && month && day ? `${month}/${day}/${year}` : "";
    // One page: "JOIN NOW" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join now$/i,
      signUp: true,
      questions: QUESTIONS,
      existingAccount: EXISTING_ACCOUNT,
      blockers: [
        { selector: CODE_BOXES, what: "the 6-digit code Frontier emailed you", emailed: true },
        { text: /\bverify your date of birth\b/i, what: "your date of birth, to confirm it's you" },
      ],
      beforePage: async ({ cdp }, scan) => {
        await cdp.evaluate(UNMARK_CLOSED_SLIDERS);
        const box = scan.fields.find((f) => f.name === "birth_date");
        if (box && !box.value && birthDate) await cdp.fill(`[data-pq-id="${box.pqId}"]`, birthDate, { keyByKey: true });
      },
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
