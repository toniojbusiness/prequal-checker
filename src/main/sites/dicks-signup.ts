import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

/**
 * DICK'S Sporting Goods, Golf Galaxy and Public Lands share one free account (with ScoreCard
 * rewards), signed in through sso.dickssportinggoods.com (Auth0). The account page sends a
 * visitor to its sign-in page, whose "Join Now" link opens the sign-up: name, phone and email
 * first (/u/signup/identifier; the site's code only hands them to the next step), then a
 * 6-digit code the site emails, which the user enters (/u/email-identifier/challenge) or Gmail
 * types from the email (see SignupAdapter.emailed), then
 * the password step, whose Continue creates the account.
 */
export default {
  kind: "signup",
  id: "dicks-signup",
  name: "DICK'S Sporting Goods, Golf Galaxy, Public Lands",
  startUrl: "https://www.dickssportinggoods.com/MyAccount/AccountSummary",
  allowedDomains: ["dickssportinggoods.com"],
  testRunSideEffect: "emails you a verification code",
  // The code comes from notifications.dcsg.com, DICK'S own mailing domain.
  emailed: { from: ["dickssportinggoods.com", "dcsg.com"] },
  async fill(ctx) {
    await ctx.cdp.waitUntil(`location.pathname === "/u/login/identifier"`, 30_000, "the sign-in page");
    await clickLink(ctx.cdp, /^join now$/i);
    return fillSteps(ctx, {
      next: /^continue$/i,
      // Every step's button says "Continue": only the details and code steps' move on.
      nextOnlyAt: /^https:\/\/sso\.dickssportinggoods\.com\/u\/(signup\/identifier|email-identifier\/challenge)$/,
      // The password step's button reads "Join Now" (seen in a real run).
      submit: /^(continue|join now)$/i,
      signUp: true,
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
