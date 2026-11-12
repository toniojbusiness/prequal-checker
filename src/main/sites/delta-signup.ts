import { withPasswordRule } from "../adapters/kit/password";
import { withUsernameRule } from "../adapters/kit/username";
import { DEEP } from "../cdp";
import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import type { Profile } from "../../shared/types";

/**
 * The form's password rule, as its own message lists it: 8 to 20 characters with a number, a
 * capital and a lowercase letter, no "@" or "<", at most 3 special characters, and not holding
 * the email or the username (nor the SkyMiles number, which the run doesn't know).
 */
const takesPassword = (password: string, p: Profile) =>
  /^(?=.*\d)(?=.*[A-Z])(?=.*[a-z])[^@<]{8,20}$/.test(password)
  && (password.match(/[^A-Za-z0-9]/g) ?? []).length <= 3
  && ![p.email, p.username].some((v) => v && password.toLowerCase().includes(v.toLowerCase()));

/**
 * The username rule, from the form's definitions and message: at least 6 letters and digits, no
 * special characters, and not all digits (the site reads that as a SkyMiles number). Unique too,
 * which only the site can tell: it says "A unique username is required for each account."
 */
const USERNAME_RULE = /^(?!\d+$)[A-Za-z0-9]{6,132}$/;

const global = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

const QUESTIONS: SiteQuestion[] = [
  // The date of birth is three lists ("Jan" to "Dec", 1 to 31, the years), named "month_dropdown"
  // and so on; since October 2026 buttons that open a listbox, "Month", "Date" and "Year" over
  // their placeholders ("MM", "DD", "YYYY"), known by those words alone, now with
  // "required" after them ("Month required").
  { ...global("birthMonth"), ask: [/\bmonth_dropdown\b/, /^month( required)?( \||$)/] },
  { ...global("birthDay"), ask: [/\bdate_dropdown\b/, /^date( required)?( \||$)/] },
  { ...global("birthYear"), ask: [/\byear_dropdown\b/, /^year( required)?( \||$)/] },
];

/**
 * Delta's "Join SkyMiles" (delta.com/joinskymiles) takes three steps, read from the app's own
 * form definitions past the first: "Basic Info" (first, optional middle and last name, an
 * optional suffix, the date of birth, see QUESTIONS, and gender, its list "Male" and "Female"),
 * then "NEXT"; "Contact Info" (the email twice, an unticked "Subscribe to email notifications"
 * box, left, and the address: country, on the US, an optional company, two lines, city, a state
 * list and postal code), then "NEXT"; and "Login Info" (a username, required: the profile's when
 * it fits USERNAME_RULE, else the user's; the password twice; and two security questions with
 * answers, the user's), then "Submit", which creates the account. Creating it signs the new member in and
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
    // The month list is a custom dropdown whose own element doesn't show: it is waited for by its presence.
    await ctx.cdp.waitUntil(`(() => { ${DEEP} return !!deepOne('[name="month_dropdown"], #month_dropdown, button#month[aria-haspopup="listbox"]'); })()`, 30_000, "the date of birth's month list");
    const withPassword = withPasswordRule(ctx, takesPassword, "Delta takes only passwords of 8 to 20 characters with a number, a capital and a lowercase letter, no @ or <, at most 3 special characters, and not holding your email or username");
    const run = withUsernameRule(withPassword, USERNAME_RULE, "Delta takes only usernames of 6 or more letters and digits, not all digits");
    return fillSteps(run, {
      next: /^next$/i,
      submit: /^submit$/i,
      signUp: true,
      questions: QUESTIONS,
      maxSteps: 5,
    });
  },
} satisfies SignupAdapter;
