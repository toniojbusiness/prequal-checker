import { withPasswordRule } from "../adapters/kit/password";
import { withUsernameRule } from "../adapters/kit/username";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Use at least 6 characters. Include at least a letter and a number." */
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{6,}$/;

/** "Username must be between 4 and 30 characters" of "letters, numbers, dots, and underscores". */
const USERNAME_RULE = /^[A-Za-z0-9._]{4,30}$/;

/**
 * FishAngler (catch-log app and community), on its own site, one form in two steps: email and one
 * password, then "Sign up with email" shows first and last name and a username (the profile's,
 * where it fits); "Get started" makes the free account ("By continuing, you agree to our Terms of
 * Service" has no box). Apple and Google sign-in are never clicked.
 */
export default {
  kind: "signup",
  id: "fishangler-signup",
  name: "FishAngler",
  startUrl: "https://www.fishangler.com/signup",
  allowedDomains: ["fishangler.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form#signup-form";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    const named = withUsernameRule(ctx, USERNAME_RULE, "FishAngler takes only usernames of 4 to 30 letters, digits, dots and underscores");
    const run = withPasswordRule(named, PASSWORD_RULE, "FishAngler takes only passwords of 6 or more characters with a letter and a digit");
    return fillSteps(run, { next: /^sign up with email$/i, submit: /^get started$/i, signUp: true, form, maxSteps: 3 });
  },
} satisfies SignupAdapter;
