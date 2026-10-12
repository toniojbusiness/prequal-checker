import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Trash Nothing (giving and getting free things), on its own site: its sign-up page opens on a
 * chooser, whose "Or, sign up with email and password" opens the email and a password. "Create
 * Account" creates the free account.
 */
export default {
  kind: "signup",
  id: "trashnothing-signup",
  name: "Trash Nothing",
  startUrl: "https://trashnothing.com/app/user/new",
  allowedDomains: ["trashnothing.com"],
  category: "services",
  async fill(ctx) {
    // The page opens on its chooser; this link opens the email form.
    if (!(await clickButtonIfShown(ctx.cdp, /sign up with email and password/i, 15_000))) await clickLink(ctx.cdp, /sign up with email and password/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
