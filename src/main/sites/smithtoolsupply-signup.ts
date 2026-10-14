import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Smith Tool & Supply (automotive and industrial tools, compressors and abrasives, New Bethlehem,
 * Pennsylvania), on its own PHP site: /register is one form asking the email twice, the password
 * twice, first and last name, a company, a phone (no code is texted) and a fax, the company and fax
 * left empty; its "Submit" creates the account and signs it in, showing "Your request has been
 * completed successfully!" over the account's own edit form (the email, the old and new password),
 * which is never sent. The header's search box is never sent.
 */
export default {
  kind: "signup",
  id: "smithtoolsupply-signup",
  name: "Smith Tool & Supply",
  startUrl: "https://www.smithtoolsupply.com/register",
  allowedDomains: ["smithtoolsupply.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = 'form[action="/register"]';
    await ctx.cdp.waitFor(`${form} #verify_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, madeText: /\byour request has been completed successfully\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
