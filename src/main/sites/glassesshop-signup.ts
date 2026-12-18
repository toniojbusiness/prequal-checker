import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form#create-account-form";

/** Whether the create form's "Register" button is on screen. */
const REGISTER_SHOWN = `[...document.querySelectorAll(${JSON.stringify(`${FORM} button`)})].some(b => /^register$/i.test(b.innerText.trim()) && b.getClientRects().length > 0)`;

/**
 * A narrow page's "Create Account" tab, neither a link nor a button: the innermost element on
 * screen reading just that.
 */
const CREATE_TAB = `[...document.querySelectorAll("body *")].filter(t => /^create account$/i.test((t.innerText || "").trim()) && t.getClientRects().length > 0).pop()`;

/**
 * GlassesShop (eyeglasses), on its own site. A wide register page shows its Log In form and its
 * create form ("Create Account, Get 1 credits!") side by side; a narrow one opens on its Log In
 * tab, with a "Create Account" tab beside it holding the create form: a title (left as the site
 * has it), first and last name, email, the password twice and a newsletter box (unticked if the
 * site ticks it). "Register" creates the account; the Log In form is never filled.
 */
export default {
  kind: "signup",
  id: "glassesshop-signup",
  name: "GlassesShop",
  startUrl: "https://www.glassesshop.com/register",
  allowedDomains: ["glassesshop.com"],
  category: "vision",
  async fill(ctx) {
    await ctx.cdp.waitUntil(`!!document.querySelector(${JSON.stringify(FORM)})`, 30_000, "the create form");
    // Behind its tab on a narrow page.
    if (!(await ctx.cdp.evaluate<boolean>(REGISTER_SHOWN))) {
      await ctx.cdp.waitUntil(`(${REGISTER_SHOWN}) || !!(${CREATE_TAB})`, 15_000, 'the "Create Account" tab');
      if (!(await ctx.cdp.evaluate<boolean>(REGISTER_SHOWN))) await ctx.cdp.evaluate(`(${CREATE_TAB}).click()`);
    }
    await ctx.cdp.waitUntil(REGISTER_SHOWN, 15_000, "the create form");
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
