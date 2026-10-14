import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Primarily Primates (Friends of Animals' primate sanctuary in Texas), on WordPress. Its
 * registration form asks a username (the profile's) and the email; "Register" makes the free
 * account and emails a link to set the password, which Gmail opens in the panel.
 */
export default {
  kind: "signup",
  id: "primarilyprimates-signup",
  name: "Primarily Primates",
  startUrl: "https://primarilyprimates.org/wp-login.php?action=register",
  allowedDomains: ["primarilyprimates.org"],
  category: "services",
  emailed: { from: ["primarilyprimates.org"], link: "primarilyprimates.org", setPassword: /^(save|set|reset|submit)( (the |new )?password)?$/i },
  async fill(ctx) {
    const form = "form#registerform";
    await ctx.cdp.waitFor(`${form} input#user_email`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
