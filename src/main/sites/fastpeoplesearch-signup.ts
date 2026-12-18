import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The password box's own rule (its minlength, and its hint "At least 8 characters"). */
const PASSWORD_RULE = /^.{8,}$/;

/**
 * FastPeopleSearch's free account, on its Pro site (pro.fastpeoplesearch.com, the "Sign In" of
 * fastpeoplesearch.com): its pricing page ends in "Create a free account and pick your first
 * plan", whose "Create free account" opens /auth/register. "Create your account" asks the first
 * and last name (optional), the email and a password, with no terms box; "Create account" makes
 * the account, signs it in and opens the site's own survey (/onboarding), then its reports page.
 * Plans are picked after that, and the run never picks one nor enters a card. The form runs a
 * Cloudflare Turnstile check only as "Create account" is clicked, drawn only where it wants a tick
 * (its scripts: appearance "interaction-only", execution "execute"), which is then the user's
 * (captchaAtSubmit).
 */
export default {
  kind: "signup",
  id: "fastpeoplesearch-signup",
  name: "FastPeopleSearch",
  startUrl: "https://pro.fastpeoplesearch.com/auth/register",
  allowedDomains: ["fastpeoplesearch.com"],
  category: "services",
  captchaAtSubmit: true,
  async fill(ctx) {
    await ctx.cdp.waitFor('form input[name="password"][autocomplete="new-password"]', 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "FastPeopleSearch takes only passwords of 8 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
