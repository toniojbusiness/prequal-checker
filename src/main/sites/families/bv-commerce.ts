import { fillSteps } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { SignupAdapter } from "../../adapters/types";

/** BV Commerce's new-user block with its button (which some themes put outside the fields' panel), inside the page's one ASP.NET form beside the sign-in block. */
const BLOCK = "#ctl00_MainContentHolder_pnlNewUser";

/** Its create button: a "Create" or "Create Account" submit on some themes, a "Create New" image without text on others. */
const BUTTON = "#ctl00_MainContentHolder_NewUserControl1_btnSaveChanges";

/**
 * Stores on BV Commerce (ASP.NET), each with its own accounts. Its login.aspx carries a sign-in
 * block and a "New Users, Please Create an Account" block in one form: the email, first and last
 * name and the password twice, with a username, a password hint and its answer where the store
 * asks them (the hint and answer left empty). The block's button creates the account; an image
 * button is named "Create New" first, and again whenever the store draws the block anew as it is
 * filled (TruckSpring's). The sign-in block's button is never clicked.
 */
export function bvCommerceSignup(id: string, name: string, startUrl: string, category: Category): SignupAdapter {
  const host = new URL(startUrl).hostname;
  const domain = host.split(".").slice(-2).join(".");
  const named = `(() => {
    const name = () => {
      const b = document.querySelector(${JSON.stringify(BUTTON)});
      if (b && b.type === "image" && b.getAttribute("aria-label") !== "Create New") { b.setAttribute("role", "button"); b.setAttribute("aria-label", "Create New"); }
    };
    name();
    if (!window.__pqBvNamed) { window.__pqBvNamed = true; new MutationObserver(name).observe(document.documentElement, { subtree: true, childList: true }); }
    return true;
  })()`;
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [domain],
    category,
    async fill(ctx) {
      await ctx.cdp.waitFor(`${BLOCK} input[name$="NewUserControl1$PasswordConfirmField"]`, 30_000);
      await ctx.cdp.evaluate(named);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, {
        next: /(?!)/,
        submit: /^create( new| account)?$/i,
        signUp: true,
        form: BLOCK,
        maxSteps: 2,
        beforePage: async ({ cdp }) => {
          await cdp.evaluate(named);
        },
      });
    },
  };
}
