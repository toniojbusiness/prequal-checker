import { waitForBox } from "../adapters/kit/signupSteps";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";

/**
 * Logi ID draws its "CREATE" button as a plain div (class "button", tabindex 0, with a click
 * handler) inside a "submit" box, which no scan reads as a button. It is marked as one.
 */
async function markCreateButton(ctx: AdapterContext): Promise<void> {
  await ctx.cdp.evaluate(`document.querySelectorAll(".submit > div.button:not([role])").forEach(el => { if (/^create$/i.test(el.innerText.trim())) el.setAttribute("role", "button"); })`);
}

/**
 * Logitech's account is a Logi ID: logitech.com/en-us/my-account sends the browser on to its log
 * in page on id.logi.com, whose "CREATE AN ACCOUNT" swaps in the create form ("Complete all
 * fields to create your Logi ID"): first and last name, a date of birth (Month and Day lists, a
 * Year box), email and password, and an "I want personalized marketing from Logitech" box, left
 * as it is. "CREATE" agrees by the click itself ("By creating an account, you agree to our Terms
 * of Service ... You agree to receive text messages and/or email communications"): there is no
 * terms box, and no way to create the account without that consent to Logitech's messages. The
 * run unticks only optional marketing boxes, so this is unchanged. The site then emails a link
 * to verify the email ("Verify your email"). An invisible hCaptcha guards the page and can raise
 * a challenge, which goes to the user. "USE PASSKEY INSTEAD" and "HAVE AN ACCOUNT? LOGIN" are
 * never clicked. A known email gets "User account already exists." Once it is sent, Gmail opens
 * the emailed link in the panel (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "logitech-signup",
  name: "Logitech",
  startUrl: "https://www.logitech.com/en-us/my-account",
  allowedDomains: ["logitech.com", "logi.com"],
  emailed: { from: ["logitech.com", "logi.com"], link: "logi.com" },
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create an account$/i, 30_000);
    await waitForBox(ctx, /\bfirst/i, 30_000, "the create-account form");
    await markCreateButton(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create$/i,
      signUp: true,
      existingAccount: /\buser account already exists\b/i,
      // Again in case the page draws the form anew, without the mark.
      beforePage: (ctx) => markCreateButton(ctx),
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
