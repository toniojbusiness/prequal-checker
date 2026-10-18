import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its labels point at ids its boxes don't carry, so each of these boxes is given its label's words. */
const LABELS = { fname: "First name", lname: "Last name", phone: "Phone", addressOne: "Address line 1", addressTwo: "Address line 2", state_id: "State" };

/**
 * Copperfield's Books (an independent bookstore, Spring, Texas), on the ChrisLands store
 * platform: its sign-up form asks the name, a phone (no code is texted), email, the password twice
 * and the address, with a terms box ("I have read and accept the Terms of Service"), which is
 * ticked; "Signup" makes the account. Its hidden, unnamed password box, a trap for browsers'
 * autofill, is never seen, so never filled.
 */
export default {
  kind: "signup",
  id: "copperfields-books-signup",
  name: "Copperfield's Books",
  startUrl: "https://www.copperfieldsbooks.net/account/create",
  allowedDomains: ["copperfieldsbooks.net"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form[action$="/account/create"]';
    await ctx.cdp.waitFor(`${form} input#retype`, 30_000);
    await ctx.cdp.evaluate(`Object.entries(${JSON.stringify(LABELS)}).forEach(([name, words]) => document.querySelector(${JSON.stringify(form)} + ' [name="' + name + '"]')?.setAttribute("aria-label", words))`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^signup$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
