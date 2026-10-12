import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The register page's "Create Account" tab, neither a link nor a button: the innermost element on
 * screen reading just that.
 */
const CREATE_TAB = `[...document.querySelectorAll("body *")].filter(t => /^create account$/i.test((t.innerText || "").trim()) && t.getClientRects().length > 0).pop()`;

/**
 * GlassesShop (eyeglasses), on its own site: the register page opens on its Log In tab, with a
 * "Create Account" tab beside it holding the create form. "Register" creates the account; the Log
 * In tab's form is never filled.
 */
export default {
  kind: "signup",
  id: "glassesshop-signup",
  name: "GlassesShop",
  startUrl: "https://www.glassesshop.com/register",
  allowedDomains: ["glassesshop.com"],
  category: "vision",
  async fill(ctx) {
    await ctx.cdp.waitUntil(`!!(${CREATE_TAB})`, 30_000, 'the "Create Account" tab');
    await ctx.cdp.evaluate(`(${CREATE_TAB}).click()`);
    await ctx.cdp.waitUntil(`[...document.querySelectorAll("button")].some(b => /^register$/i.test(b.innerText.trim()) && b.getClientRects().length > 0)`, 15_000, "the create form");
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
