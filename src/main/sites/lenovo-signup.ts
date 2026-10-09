import { check, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { enterEmail } from "../adapters/kit/emailFirst";

/** The create-account form, apart from the header search and the footer's email and country boxes. */
const FORM = "form.register-main";

/** "Personal" on "Choose Your Account Type", one of three cards whose buttons all say "Continue". */
const PERSONAL = 'span.submit[role="button"][aria-label^="Personal"]';

const QUESTIONS: SiteQuestion[] = [
  // The phone box is named "uEmail" (id "phoneno"), which would read it as the email.
  { id: "phone", ask: [/\| phoneno( \||$)/], controls: ["text"], answer: (p) => text(p.phone) },
  // "Yes, I have read and accepted the Privacy Policy. I confirm that I am 16 years of age or older."
  { id: "termsAgreement", ask: [/\bi have read and accepted the\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * Lenovo's account page (/us/en/account/login/index.html) starts by email alone ("Welcome! Enter
 * your email to begin signing in or creating a new account."): "Continue" looks the email up,
 * scored by an invisible reCAPTCHA that can fall back to a checkbox. A known email gets "Welcome
 * back! Please enter your password", or a code the site emails at once for an account that signs
 * in by one-time code, and the run stops there. A new email leads to /account/register/create.html
 * ("Choose Your Account Type": Personal, Lenovo Pro for Business, Lenovo Education), where the run
 * picks Personal, then to /account/register/register.html ("Create Account"): the email from the
 * first page, first and last name, an optional phone number, a password of 8 to 20 characters
 * with an upper and a lower case letter, a number and a symbol, twice, then "My Lenovo Rewards
 * Signup" (which also opts in to marketing emails) and "Lenovo Email Signup", both left as they
 * are, and a required "Yes, I have read and accepted the Privacy Policy. I confirm that I am 16
 * years of age or older.", ending in "Continue". With the store's "Enable OTP Registration" on (it
 * was while mapping), "Continue" registers the account and opens "Verify Account": a 6-digit code
 * the site emails, typed one digit per box, which goes to the user before "Verify & Create
 * Account", or Gmail types it from the email and clicks that (see SignupAdapter.emailed). A test run stops on "Continue", before any code is sent. The two register pages were
 * mapped with --explore by their addresses and the steps between them from the site's scripts;
 * the email lookup itself was never sent.
 */
export default {
  kind: "signup",
  id: "lenovo-signup",
  name: "Lenovo",
  startUrl: "https://account.lenovo.com/us/en/account/login/index.html",
  allowedDomains: ["lenovo.com"],
  emailed: { from: ["lenovo.com"], confirm: /^verify & create account$/i },
  async fill(ctx) {
    const { cdp } = ctx;
    const found = await enterEmail(ctx, {
      email: "#emailInput",
      button: /^continue$/i,
      newEmail: /\bchoose your account type\b/i,
      knownEmail: /\bwelcome back! please enter your password\b|\bplease enter the code\s+we just\s+emailed\b/i,
    });
    if (found === "existing-account") {
      ctx.log("The site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    await cdp.waitFor(PERSONAL, 30_000);
    await cdp.click(PERSONAL);
    await cdp.waitFor(`${FORM} #uFname`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^continue$/i,
      signUp: true,
      form: FORM,
      questions: QUESTIONS,
      blockers: [{ selector: 'input[aria-label="Digit 1 of 6"]', what: "the code it emailed you", emailed: true }],
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
