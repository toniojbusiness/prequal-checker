import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The email-first page's box, and its Continue: a submit input named only by a span beside it. */
const EMAIL = "#ap_email_login";
const CONTINUE = '#ap_login_form input[type="submit"]';

/**
 * Page-side: Amazon draws a button as a span with its words under an unnamed submit input that
 * takes the click (span.a-button > input.a-button-input, named only by aria-labelledby), so a
 * click on the words lands on the input. Each such input is given its span's words as its
 * aria-label, which makes it the button the filler finds and clicks.
 */
const NAME_BUTTONS = `(() => {
  for (const el of document.querySelectorAll("input.a-button-input[aria-labelledby]")) {
    if (el.getAttribute("aria-label")) continue;
    const words = (document.getElementById(el.getAttribute("aria-labelledby"))?.innerText ?? "").trim();
    if (words) el.setAttribute("aria-label", words);
  }
})()`;

/**
 * Amazon signs in and creates accounts from one email-first page ("Sign in or create account",
 * "Enter mobile number or email"), reached from the home page's "Start here." link. Its form also
 * holds the hidden password box a known email gets, so the email is typed here and the filler
 * goes on from the step after it: a new email gets "Proceed to create an account" (see
 * NAME_BUTTONS), which opens the create-account form: "Your name" (first and last in one box)
 * and a password of at least 6 characters, twice. Its "Continue" creates the account. What
 * Amazon asks after that button is past where a test run stops, so it is not mapped: a code box
 * or a bot check there goes to the user, as on any site.
 */
export default {
  kind: "signup",
  id: "amazon-signup",
  name: "Amazon",
  startUrl:
    "https://www.amazon.com/ap/register?openid.return_to=https%3A%2F%2Fwww.amazon.com%2F%3F_encoding%3DUTF8%26ref_%3Dnav_newcust&openid.identity=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.assoc_handle=usflex&openid.mode=checkid_setup&openid.claimed_id=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0",
  allowedDomains: ["amazon.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor(EMAIL, 30_000);
    // Key by key, as the page checks the address as it is typed.
    await ctx.cdp.fill(EMAIL, ctx.profile.email, { keyByKey: true });
    await ctx.cdp.sleep(1000);
    await ctx.cdp.click(CONTINUE);
    await ctx.cdp.waitUntil(`!document.querySelector(${JSON.stringify(EMAIL)})`, 30_000, "Amazon's step after its email");
    return fillSteps(ctx, {
      next: /^proceed to create an account$/i,
      // The create form's own button reads "Continue": it counts only on the form's page.
      submit: /^continue$/i,
      createPage: /\/ap\/register\b/,
      signUp: true,
      maxSteps: 4,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(NAME_BUTTONS);
      },
    });
  },
} satisfies SignupAdapter;
