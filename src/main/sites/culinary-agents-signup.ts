import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Culinary Agents, the restaurant and hospitality job board, on its own Rails site: the "Sign up"
 * page shows social buttons above a "sign up with email" link, which opens the form `#signup-form`
 * (first and last name, email, the password twice). "Sign up" creates the job-seeker account and
 * agrees to the User Agreement by the click itself and opens its onboarding (/talents/signup), and
 * the site emails a link to confirm the address. The page's log-in form is never filled.
 */
export default {
  kind: "signup",
  id: "culinary-agents-signup",
  name: "Culinary Agents",
  startUrl: "https://culinaryagents.com/users/sign_up",
  allowedDomains: ["culinaryagents.com"],
  category: "services",
  emailed: { from: ["culinaryagents.com"], link: "culinaryagents.com" },
  async fill(ctx) {
    const form = "form#signup-form";
    await ctx.cdp.waitFor(form, 30_000);
    const shown = await ctx.cdp.evaluate<boolean>(`!!document.querySelector('${form} input[name="user[email]"]')?.getClientRects().length`);
    if (!shown) await clickLink(ctx.cdp, /^sign up with email$/i);
    await ctx.cdp.waitFor(`${form} input[name="user[password_confirmation]"]`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
