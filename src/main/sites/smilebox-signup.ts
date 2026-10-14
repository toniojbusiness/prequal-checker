import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Smilebox (eCards, invitations and photo slideshows), on its own WordPress site: the header's
 * "Sign Up" opens a dialog whose "or create an account" part asks your name (the full name), the
 * email and a password (8 or more characters), with two marketing boxes the site ticks
 * (unticked); its "Sign Up" creates the account. That button is a plain div, so it is given the
 * button role first. The dialog's sign-in part is never filled.
 */
export default {
  kind: "signup",
  id: "smilebox-signup",
  name: "Smilebox",
  startUrl: "https://www.smilebox.com/",
  allowedDomains: ["smilebox.com"],
  category: "services",
  async fill(ctx) {
    const form = "#sb-signup-form";
    // The header's "Sign Up" shows only in a wide window; its click handler opens the dialog either way.
    await ctx.cdp.waitUntil(`document.querySelector('a[data-form="signup"]')`, 30_000, "the Sign Up link");
    await ctx.cdp.evaluate(`document.querySelector('a.sign-in-button[data-form="signup"]')?.click()`);
    await ctx.cdp.waitFor(`${form} #sb-form-sign-password`, 15_000);
    await ctx.cdp.evaluate(`document.querySelector("${form} .signup-btn")?.setAttribute("role", "button")`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
