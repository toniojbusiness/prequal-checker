import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The create form (the one with a phone box), with the nearest box around it that also holds its
 * "Create Account" button, which sits outside the form, marked for the run to keep to.
 */
const MARK_CREATE = `(() => {
  const form = [...document.querySelectorAll("form")].find(f => f.querySelector('input[name^="telephone"]'));
  for (let el = form; el; el = el.parentElement) {
    if ([...el.querySelectorAll("button")].some(b => /^create account$/i.test(b.innerText.trim()))) {
      el.dataset.pqCreate = "";
      return true;
    }
  }
  return false;
})()`;

/**
 * Hobby Lobby (arts, crafts and home decor), on its own site: its login page holds the sign-in form
 * and, beside it, "Create an Account" (name, email, mobile phone and password), whose "Create
 * Account" button sits outside its form; that button creates the account.
 */
export default {
  kind: "signup",
  id: "hobbylobby-signup",
  name: "Hobby Lobby",
  startUrl: "https://www.hobbylobby.com/login",
  allowedDomains: ["hobbylobby.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    await ctx.cdp.waitUntil(MARK_CREATE, 30_000, "the create form");
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "[data-pq-create]", maxSteps: 2 });
  },
} satisfies SignupAdapter;
