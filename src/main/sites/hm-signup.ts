import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * The optional date of birth's month, day and year boxes (dateOfBirth-M, -D and -Y), left empty.
 * The site checks them as one date, marking each invalid until all three are in, moves the focus
 * on as each box fills, and sends a click on a later box to an empty earlier one: filled one box
 * at a time, every part looked refused, and the run left them invalid.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "birthDate", ask: [/\bdateofbirth-[mdy]\b/], controls: ["text"], answer: () => leave() }];

/**
 * H&M's register page is one form: email, a password and an optional date of birth in month,
 * day and year boxes (left empty, see QUESTIONS), ending in "SIGN UP". "ADD MORE INFO TO EARN MORE POINTS" only opens
 * optional first and last name boxes, so it is never clicked. There is no terms box: signing up
 * agrees to the H&M Membership terms by the click itself, and makes the account an H&M Member,
 * who is sent "Member benefits and promotions" by email with no box to opt out on the form
 * (unsubscribing comes later). The run unticks only optional marketing boxes, so this is
 * unchanged. The cookie banner is answered with "ONLY REQUIRED COOKIES".
 */
export default {
  kind: "signup",
  id: "hm-signup",
  name: "H&M",
  startUrl: "https://www2.hm.com/en_us/register",
  allowedDomains: ["hm.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="email"]', 30_000);
    await declineCookies(ctx.cdp, { reject: /^only required cookies$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[name="password"])', maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
