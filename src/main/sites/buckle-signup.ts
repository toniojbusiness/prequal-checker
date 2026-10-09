import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The register page's form, served by Buckle's sign-in server (auth.buckle.com). */
const REGISTER_FRAME = 'iframe[src*="auth.buckle.com/register"]';

/**
 * Buckle's "Register For An Account" page (www.buckle.com/register) holds its form in an iframe
 * from auth.buckle.com, which is cross-origin, so the run can't click in it: the frame's own
 * address (register?client_id=site&tabs=true) is opened as the page instead, as Buckle's sign-in
 * frame is at /oauth2/authorization/site. The form asks for full name, email, a password and a
 * phone number (all required), an optional gender, and ends in "REGISTER", which creates the
 * account. Its "I agree to and accept the terms and conditions for joining Buckle Rewards" box
 * (the free rewards program) is ticked with the account; the news-and-offers box, which starts
 * ticked, is unticked, and the stay-signed-in box is left as it is. Its password rule, as the
 * form says when it turns one down: "Password must be 8 to 32 characters with numbers, letters,
 * or !@#$%^&*".
 */
export default {
  kind: "signup",
  id: "buckle-signup",
  name: "Buckle",
  startUrl: "https://www.buckle.com/register",
  allowedDomains: ["buckle.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor(REGISTER_FRAME, 30_000);
    await cdp.goto(await cdp.evaluate<string>(`document.querySelector(${JSON.stringify(REGISTER_FRAME)}).src`));
    await cdp.waitFor('input[name="fullName"]', 30_000);
    const run = withPasswordRule(ctx, /^[A-Za-z0-9!@#$%^&*]{8,32}$/, "Buckle takes only passwords of 8 to 32 letters, digits and !@#$%^&*");
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
