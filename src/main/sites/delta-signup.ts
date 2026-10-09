import { withPasswordRule } from "../adapters/kit/password";
import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import type { Profile } from "../../shared/types";

/**
 * The form's password rule, as its own message lists it: 8 to 20 characters with a number, a
 * capital and a lowercase letter, no "@" or "<", at most 3 special characters, and not the
 * email (nor the SkyMiles number or username, which the run doesn't know).
 */
const takesPassword = (password: string, p: Profile) =>
  /^(?=.*\d)(?=.*[A-Z])(?=.*[a-z])[^@<]{8,20}$/.test(password)
  && (password.match(/[^A-Za-z0-9]/g) ?? []).length <= 3
  && !(p.email && password.toLowerCase().includes(p.email.toLowerCase()));

const global = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

const QUESTIONS: SiteQuestion[] = [
  // The date of birth is three lists ("Jan" to "Dec", 1 to 31, the years), labelled only by
  // their placeholders ("MM", "DD", "YYYY") and named "month_dropdown" and so on.
  { ...global("birthMonth"), ask: [/\bmonth_dropdown\b/] },
  { ...global("birthDay"), ask: [/\bdate_dropdown\b/] },
  { ...global("birthYear"), ask: [/\byear_dropdown\b/] },
];

/**
 * Delta's "Join SkyMiles" (delta.com/joinskymiles) takes three steps, read from the app's own
 * form definitions past the first: "Basic Info" (first, optional middle and last name, an
 * optional suffix, the date of birth, see QUESTIONS, and gender, its list "Male" and "Female"),
 * then "NEXT"; "Contact Info" (the email twice, an unticked "Subscribe to email notifications"
 * box, left, and the address: country, on the US, an optional company, two lines, city, a state
 * list and postal code), then "NEXT"; and "Login Info" (a username, required and not in the
 * profile, so the user's; the password twice; and two security questions with answers, also the
 * user's), then "Submit", which creates the account. Creating it signs the new member in and
 * emails a code to confirm the email (Ping Identity), which goes to the user, or Gmail types it
 * from the email (see SignupAdapter.emailed); a test run stops on "Submit" and sends nothing. There is no terms box. The page draws its form a few
 * seconds after it loads (none of it showed on one of 3 loads at first), so the run waits for
 * it. Chrome's automation was refused ("Access Denied"); no bot check showed on 3 loads in the
 * app.
 */
export default {
  kind: "signup",
  id: "delta-signup",
  name: "Delta SkyMiles",
  startUrl: "https://www.delta.com/joinskymiles/",
  allowedDomains: ["delta.com"],
  emailed: { from: ["delta.com"] },
  async fill(ctx) {
    await ctx.cdp.waitFor('[name="month_dropdown"]', 30_000);
    const run = withPasswordRule(ctx, takesPassword, "Delta takes only passwords of 8 to 20 characters with a number, a capital and a lowercase letter, no @ or <, at most 3 special characters, and not your email");
    return fillSteps(run, {
      next: /^next$/i,
      submit: /^submit$/i,
      signUp: true,
      questions: QUESTIONS,
      maxSteps: 5,
    });
  },
} satisfies SignupAdapter;
