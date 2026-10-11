import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule, in its own words: "Minimum 8 Characters, Must Contain One Capital Letter and One Numeral". */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d).{8,}$/;

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/** The street box and the state list, labelled only "Required" and "Required select", known by their names. */
const QUESTIONS: SiteQuestion[] = [
  { ...globalQuestion("addressLine1"), ask: [/^required \| address\b/] },
  { ...globalQuestion("state"), ask: [/\bstate_province\b/] },
];

/**
 * Hamilton Beach, on its own site. Its register page is one form: first, optional middle and last
 * name, a full address, phone, email, the password twice and an email-list box (unticked if the
 * site ticks it). Each box's label is its error message ("Required"), so the boxes are known by
 * their names (see QUESTIONS). "Complete My Registration" creates the account; the footer's own
 * "Sign Up" joins the mailing list and is outside the form. TrustArc's cookie banner, which
 * covers the form, is answered "Required Only" first.
 */
export default {
  kind: "signup",
  id: "hamiltonbeach-signup",
  name: "Hamilton Beach",
  startUrl: "https://hamiltonbeach.com/register",
  allowedDomains: ["hamiltonbeach.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^required only$/i });
    const form = "form#register";
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Hamilton Beach takes only passwords of at least 8 characters with a capital letter and a numeral");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^complete my registration$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
