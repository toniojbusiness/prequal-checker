import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The create-account form, apart from the sign-in form beside it and the footer's email-list box. */
const FORM = "form#createAccountForm";

/**
 * The page script's rule: at least 12 characters with a capital, a number or one of its special
 * characters, in a box that takes at most 30.
 */
const PASSWORD_RULE = /^(?=.*[A-Z\d!@#$%^&*(),.?":{}|<>]).{12,30}$/;

/** "*Name" is one box for the whole name (named "username", though it is no user name). */
const QUESTIONS: SiteQuestion[] = [
  { id: "fullName", ask: [/^\*?name \|/], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) },
];

/** The terms dialog "Create Account" opens for a new visitor. */
const TERMS = { selector: "#dialog:has(#termsOfUse)", what: "your acceptance of Tire Rack's Terms and Conditions (tick its box and accept them)" };

/** Page-side: ticks the dialog's terms box and clicks its one accepting button; whether it did. */
const ACCEPT_TERMS = `(() => {
  const dialog = document.querySelector("#dialog:has(#termsOfUse)");
  const box = dialog?.querySelector("#termsOfUse");
  const buttons = dialog ? [...dialog.querySelectorAll("button, input[type=submit], input[type=button], a[role=button]")].filter(b => b.getClientRects().length > 0 && /accept|agree|continue|submit|create account/i.test(b.innerText || b.value || "")) : [];
  if (!box || buttons.length !== 1) return false;
  if (!box.checked) box.click();
  buttons[0].click();
  return true;
})()`;

/**
 * Tire Rack's "My Account" page (/register/index.jsp), "SIGN IN OR CREATE AN ACCOUNT", carries
 * the create-account form beside the sign-in one: the name in one box, the email, a password and
 * "Remember Me", left as it is, then "Create Account". The cookie banner covers the page until it
 * is answered, with "Reject All". The form posts a hidden "newsletter=true", so a new account is
 * signed up for Tire Rack's emails, with no box to refuse them. The run unticks only optional
 * marketing boxes, so this is unchanged. "Create Account" first asks the site whether the email
 * has an account ("The email address already exists.") and whether this visit has accepted the
 * terms; a new visitor's hasn't, so it opens a "Terms and Conditions" dialog instead (a
 * "termsOfUse" box), whose acceptance clicks "Create Account" again. Creating the account agrees
 * to them, so the run ticks the box and clicks the dialog's own accepting button itself (seen in a
 * real run, its wording not recorded); a dialog it can't answer goes to the user. Akamai guards the site: it refuses plain
 * fetches and automated Chrome, and let the app's panel through on all 3 loads while mapping.
 */
export default {
  kind: "signup",
  id: "tirerack-signup",
  name: "Tire Rack",
  startUrl: "https://www.tirerack.com/register/index.jsp",
  allowedDomains: ["tirerack.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp);
    await cdp.waitFor(`${FORM} #passRegister`, 30_000);
    // Another saved password would be refused, so the user picks one for this site.
    const withPassword = withPasswordRule(ctx, PASSWORD_RULE, "Tire Rack takes only passwords of 12 to 30 characters with a capital, a number or a special character");
    // The terms dialog is answered here, as the user would: its box ticked and its accepting button clicked.
    const run = { ...withPassword, handOff: async (reason: string) => {
      if (reason.includes(TERMS.what) && (await cdp.evaluate<boolean>(ACCEPT_TERMS))) {
        ctx.log("Accepted Tire Rack's Terms and Conditions");
        await cdp.sleep(2000);
        return;
      }
      return withPassword.handOff(reason);
    } };
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: FORM,
      questions: QUESTIONS,
      existingAccount: /\bthe email address already exists\b/i,
      blockers: [TERMS],
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
