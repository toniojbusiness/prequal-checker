import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule, in its own words: at least 8 characters with a lowercase and a capital letter, a number and a special character. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

/**
 * "What best describes you?" is a list the page draws itself (Knockout's .login-dropdown and its
 * li items): opened, then "Personal" picked, which read "Personal Use/Hobbyist" until the site
 * renamed its options (the old wording matched none of them, the list stayed on "Select One" and
 * "Sign Up" was refused). True when it was.
 */
const PICK_PERSONAL_USE = `(() => {
  document.querySelector(".login-dropdown")?.click();
  const item = [...document.querySelectorAll("li.dropdown-list__item")].find((li) => /^personal\\b/i.test(li.textContent.trim()));
  item?.click();
  return !!item;
})()`;

/**
 * "Sign Up" is a span with a click handler, so it is marked as the button it is, until the page
 * opens its "Please verify your email address" pop-up over the form once the account is made: the
 * mark is then taken off, so the run sees the form sent and opens the emailed link.
 */
const MARK_SUBMIT = `(() => {
  const submit = document.querySelector("span.login-form-submit");
  if (!submit) return;
  submit.setAttribute("role", "button");
  if (window.__pqVerifyWatch) return;
  window.__pqVerifyWatch = new MutationObserver(() => {
    if (document.querySelector(".verification-form")) submit.removeAttribute("role");
  });
  window.__pqVerifyWatch.observe(document.body, { childList: true, subtree: true });
})()`;

/**
 * Printique, on its own storefront. Its sign-in app's join page is one form: a full name, email, a
 * password and a required "What best describes you?" (see PICK_PERSONAL_USE). "Sign Up" (see
 * MARK_SUBMIT) creates the account and agrees to the terms by the click itself ("By signing up,
 * you agree to the terms and conditions"). The site then emails a link to verify the address,
 * which Gmail opens; the account is active once it is.
 */
export default {
  kind: "signup",
  id: "printique-signup",
  name: "Printique",
  startUrl: "https://www.printique.com/app/signin-signup/join",
  allowedDomains: ["printique.com"],
  emailed: { from: ["printique.com"], link: "printique.com" },
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor("span.login-form-submit", 30_000);
    if (!(await cdp.evaluate<boolean>(PICK_PERSONAL_USE))) ctx.log(`"What best describes you?" has no "Personal" option`);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Printique takes only passwords of at least 8 characters with a lowercase and a capital letter, a number and a special character");
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^sign up$/i,
      signUp: true,
      beforePage: async (page) => {
        await page.cdp.evaluate(MARK_SUBMIT);
      },
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
