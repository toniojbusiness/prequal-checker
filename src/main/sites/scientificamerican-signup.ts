import { clickLink } from "../adapters/kit/links";
import { withPasswordRule } from "../adapters/kit/password";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Scientific American, on its own sign-in (id.scientificamerican.com): "Create your account to
 * continue" with the first and last name, email, a password and two newsletter and offers boxes
 * (unticked). "Continue" creates the free registered-reader account. Its sign-up address, opened
 * without the state Auth0 keeps, now lands on the sign-in page ("Log in", whose Continue signs in),
 * so its "Sign up" link is clicked first. A browser signed in to an account is sent on to its home
 * page instead, so there is nothing to create. The form lists its password rule under the box,
 * "Your password must contain: At least 8 characters", so a shorter saved password is never typed:
 * the first saved one of 8 or more characters is, else the box goes to the user.
 */
export default {
  kind: "signup",
  id: "scientificamerican-signup",
  name: "Scientific American",
  startUrl: "https://id.scientificamerican.com/u/signup",
  allowedDomains: ["scientificamerican.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    if ((await ctx.cdp.evaluate<string>("location.hostname")) === "www.scientificamerican.com") {
      ctx.log("Scientific American opened its home page, signed in, so there is an account and nothing to create");
      return "existing-account";
    }
    if (await ctx.cdp.evaluate<boolean>(`location.pathname.startsWith("/u/login")`)) {
      await clickLink(ctx.cdp, /^sign up$/i);
      await ctx.cdp.waitFor('form input[type="password"][autocomplete="new-password"], form input[name="given_name"], form input[name*="name" i]', 30_000);
    }
    const run = withPasswordRule(ctx, /^.{8,}$/, "Scientific American takes only passwords of 8 or more characters");
    return fillSteps(run, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
