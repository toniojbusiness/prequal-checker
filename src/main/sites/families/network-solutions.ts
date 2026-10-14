import { fillSteps } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { SignupAdapter } from "../../adapters/types";

/** The register button: an image ("Register User") without text, given the button role and that name. */
const NAMED = `(() => { const b = document.querySelector("#ctl00_pageContent_imbRegister"); b?.setAttribute("role", "button"); b?.setAttribute("aria-label", "Register User"); return true; })()`;

/**
 * Stores on Network Solutions' online store (ASP.NET), each with its own accounts. register.aspx
 * asks a shipping address (first and last name, country, address, ZIP, city, state and phone;
 * company and second line left empty), "Billing same as shipping", whatever the store adds (a tax
 * ID, mailing-list boxes, left as they are), the email twice and the password twice. Its register
 * image button, named first (and again as the page posts back when some boxes change), creates the
 * account. The side box's sign-in "Go" image is never clicked.
 */
export function networkSolutionsSignup(id: string, name: string, startUrl: string, category: Category): SignupAdapter {
  const host = new URL(startUrl).hostname;
  const domain = host.split(".").slice(-2).join(".");
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [domain],
    category,
    async fill(ctx) {
      await ctx.cdp.waitFor("#ctl00_pageContent_ctrlPassword_txtConfirmPassword", 30_000);
      await ctx.cdp.evaluate(NAMED);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, {
        next: /(?!)/,
        submit: /^register user$/i,
        signUp: true,
        form: "#aspnetForm",
        maxSteps: 2,
        beforePage: async ({ cdp }) => {
          await cdp.evaluate(NAMED);
        },
      });
    },
  };
}
