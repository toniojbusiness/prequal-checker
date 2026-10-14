import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Smith Tool & Supply (automotive and industrial tools, compressors and abrasives, New Bethlehem,
 * Pennsylvania), on its own PHP site: /register is one form asking the email twice, the password
 * twice, first and last name, a company, a phone (no code is texted) and a fax, the company and fax
 * left empty; its "Submit" creates the account. The header's search box is never sent.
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
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
