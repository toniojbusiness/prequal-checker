import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Heaven and Earth (crystals, minerals and gemstone jewelry, East Montpelier, Vermont), on Network
 * Solutions' online store (ASP.NET): register.aspx asks a shipping address (first and last name,
 * country, address, ZIP, city, state and phone; company and second line left empty), "Billing same
 * as shipping", the email twice and the password twice. Its register button is an image ("Register
 * User"), given the button role and that name first; it creates the account. The side box's
 * sign-in "Go" image is never clicked.
 */
export default {
  kind: "signup",
  id: "heavenandearth-signup",
  name: "Heaven and Earth",
  startUrl: "https://heavenandearthjewelry.com/register.aspx",
  allowedDomains: ["heavenandearthjewelry.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    await ctx.cdp.waitFor("#ctl00_pageContent_ctrlPassword_txtConfirmPassword", 30_000);
    const named = `(() => { const b = document.querySelector("#ctl00_pageContent_imbRegister"); b?.setAttribute("role", "button"); b?.setAttribute("aria-label", "Register User"); return true; })()`;
    await ctx.cdp.evaluate(named);
    // One page, so there is never a button to advance with; the page posts back as some boxes change.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^register user$/i,
      signUp: true,
      form: "#aspnetForm",
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(named);
      },
    });
  },
} satisfies SignupAdapter;
