import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * FrontLobby (rent reporting to the credit bureaus): its free tenant membership, "Join Our Renting
 * Community.", asks first and last name, email, a password twice and a required terms box on one
 * page; "Continue" sends them all and makes the account, and the site goes on to the tenant's
 * dashboard and its verification steps, which are the user's. The form checks, as the email is
 * typed, that its domain takes mail ("the specified domain does not appear to be a valid email
 * server" otherwise). Its Google and Microsoft sign-up buttons are never clicked, and nothing a
 * tenant pays for is started.
 */
export default {
  kind: "signup",
  id: "frontlobby-signup",
  name: "FrontLobby",
  startUrl: "https://app.frontlobby.com/signup/tenant",
  allowedDomains: ["frontlobby.com"],
  category: "finance",
  async fill(ctx) {
    await waitForBox(ctx, /first/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
