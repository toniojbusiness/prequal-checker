import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * A free Hallmark account is a Crown Rewards membership. The sign-in page ("Sign in or create an
 * account") swaps its sign-in form for the registration form when "Join today" is clicked, on
 * the same address. That form asks for first and last name, email and its confirmation, password
 * and its confirmation, then an optional mobile phone number, "I'm already a Crown Rewards member"
 * (which opens a box for the card's number) and "Sign up for marketing text messages". The phone
 * box is required only once the texts box is ticked, which the run leaves as it is, so filling
 * the phone signs up for nothing. "Create my account" creates the account and, by the click
 * itself, agrees to the Terms of Use and joins Crown Rewards. The form scores the visit with
 * reCAPTCHA Enterprise in the background; the site can fall back to a reCAPTCHA checkbox after
 * the click. The footer's email sign-up box has its own "Sign up" button, outside the form.
 */
export default {
  kind: "signup",
  id: "hallmark-signup",
  name: "Hallmark",
  startUrl: "https://www.hallmark.com/login/",
  allowedDomains: ["hallmark.com"],
  async fill(ctx) {
    const form = "form#registrationForm";
    await clickButton(ctx.cdp, /^join today$/i, 30_000);
    await ctx.cdp.waitFor(form, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
