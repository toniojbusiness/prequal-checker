import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { submitEmailStep } from "../adapters/kit/signupSteps";
import { sfccSignup } from "./families/sfcc";

/** Its cookie banner, answered before the email step and again by the family if it shows again. */
const COOKIES = { reject: /^necessary cookies only$/i };

/**
 * Maje (SMCP, its own accounts), on Salesforce Commerce Cloud: its login page starts with the
 * email alone ("Enter your email address to sign in or create an account"), and its "CONTINUE"
 * shows the create form for a new one: a title, a birthday and a store preference, and its
 * required privacy box, ticked; "Create my account" creates the account. Its cookie banner is
 * answered "Necessary cookies only", and its "Unlock 15% Off" pop-up "Decline Offer".
 */
export default { ...sfccSignup("maje-signup", "Maje", "https://us.maje.com/en/login?action=register", {
  cookies: COOKIES,
  async prepare(ctx) {
    await declineCookies(ctx.cdp, COOKIES);
    await clickButtonIfShown(ctx.cdp, /^decline offer$/i, 5000);
    await submitEmailStep(ctx, /\blogin-?email\b|^email\b/i, /^continue$/i);
  },
}), category: "retail-apparel" };
