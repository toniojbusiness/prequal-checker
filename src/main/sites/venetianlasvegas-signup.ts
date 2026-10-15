import { enterEmail } from "../adapters/kit/emailFirst";
import { withPasswordRule } from "../adapters/kit/password";
import { leave, missingHandOff, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule (its validation schema): at least 8 characters with three of a
 * capital letter, a lowercase letter, a number and a special character.
 */
const takesPassword = (password: string) =>
  password.length >= 8 && [/[A-Z]/, /[a-z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length >= 3;

/**
 * The date of birth's box: a date picker (vue-datepicker) labelled only by its placeholder,
 * MM/DD/YYYY, which takes a typed date only once Enter is pressed in it. The create button waits
 * for it ("PLEASE ENTER YOUR DATE OF BIRTH.", greyed out), as seen in a real run.
 */
const DATE_BOX = '[data-test-id="dp-input"]';

const QUESTIONS: SiteQuestion[] = [
  // "By checking the box, I request and consent to receive SMS messages about promotional
  // materials ...": optional, and the user's own choice.
  { id: "smsConsent", ask: [/^by checking the box,? i request and consent to receive sms messages\b/], controls: ["checkbox"], answer: () => leave() },
  // The date of birth's date picker, filled before the rest (see DATE_BOX): left as it is then.
  { id: "dateOfBirth", ask: [/^datepicker input\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Venetian Rewards' "Enter Your Email Address" page (venetianlasvegas.com/venetianrewards, which
 * every "Join Now" opens) asks only for the email: "Continue" looks it up and, after a moment,
 * shows a known email's sign-in in place ("Welcome Back", "Enter your password"), sends a member
 * without an online account to its activation ("You Look Familiar"), or sends a new email to
 * /venetianrewards/register, which on its own goes back to the email page. Only the email page
 * has been seen; the rest is mapped from the page's script (venetianloyalty clientlib-site) and
 * its wording. The register page ("Let's Get You Set Up") is one form: the email (locked), first
 * and last name, date of birth (MM/DD/YYYY; members must be 21 or older), country, home address
 * (typing it lists the site's own suggestions, which the city, state and ZIP boxes don't need),
 * city, state and ZIP, a phone number (a country code list and the number), which is required, a
 * password and the password again (see takesPassword), a required "I have read and agreed to the
 * Program Terms" box, and an SMS marketing box (see QUESTIONS); then "Create Account", which
 * creates the account (no code is sent) and shows a welcome page. Both steps send an invisible
 * reCAPTCHA v3 score; nothing showed for the user on 4 loads. The TrustArc cookie banner ("CONTINUE
 * TO SITE", "MANAGE PREFERENCES") sits below the form and is left as it is.
 */
export default {
  kind: "signup",
  id: "venetianlasvegas-signup",
  name: "Venetian Rewards",
  startUrl: "https://www.venetianlasvegas.com/venetianrewards",
  allowedDomains: ["venetianlasvegas.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    const email = await enterEmail(ctx, {
      email: 'input[name="username"]',
      button: /^continue$/i,
      newEmail: /\blet['’]s get you set up\b/i,
      knownEmail: /\bwelcome back\b|\benter your password\b|\byou look familiar\b|\balready a member\?|\baccount (notice|status)\b/i,
    });
    if (email === "existing-account") {
      ctx.log("Venetian Rewards already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    await cdp.waitFor('input[name="firstName"]', 30_000);
    if ((await cdp.exists(DATE_BOX)) && !ctx.profile.dateOfBirth) await ctx.handOff(missingHandOff(["dateOfBirth"]));
    else if (await cdp.exists(DATE_BOX)) {
      const [y, m, d] = ctx.profile.dateOfBirth.split("-");
      await cdp.fill(DATE_BOX, `${m}/${d}/${y}`, { blur: false, keyByKey: true });
      await cdp.press("Enter");
      await cdp.sleep(300);
      await cdp.evaluate(`document.querySelector(${JSON.stringify(DATE_BOX)})?.blur()`);
      if (!/\d{2}\/\d{2}\/\d{4}/.test(await cdp.evaluate<string>(`document.querySelector(${JSON.stringify(DATE_BOX)})?.value ?? ""`))) ctx.log("Venetian's date picker didn't take the date of birth");
    }
    const run = withPasswordRule(ctx, takesPassword, "Venetian Rewards takes only passwords of at least 8 characters with three of a capital letter, a lowercase letter, a number and a special character");
    // One page: "Create Account" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      // Its button names what is still missing until the form is complete ("PLEASE ENTER YOUR DATE
      // OF BIRTH.", "YOU MUST ACCEPT THE TERMS AND CONDITIONS TO CONTINUE", greyed out), then
      // reads "Create Account".
      submit: /^(create account|please (enter|select|choose|check|provide|confirm) .+|you must .+)$/i,
      signUp: true,
      questions: QUESTIONS,
      existingAccount: /\balready a member\?|\bit looks like you have already registered\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
