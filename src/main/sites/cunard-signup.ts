import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Cunard's "Create your account" asks for a title (Dr., Miss, Mr., Mrs., Ms., Mstr.), name,
 * email and whether you have sailed with Cunard before (a yes asks for the birthday too). Its
 * Continue only checks whether the email is known (the site's code posts to auth/user/validate)
 * and then shows "Create a password": password, an email offers box and "Do you book your
 * cruise through a Travel Advisor?". Its "Create account" creates the account
 * (auth/user/create), and the site emails a link that activates it. The page links its Terms &
 * Conditions and Privacy Policy, with no box to tick. Neither required radio is marked
 * required, nor is the title.
 * Once it is sent, Gmail opens the emailed link in the panel (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "cunard-signup",
  name: "Cunard",
  startUrl: "https://www.cunard.com/en-us/my-account-registration",
  allowedDomains: ["cunard.com"],
  emailed: { from: ["cunard.com"], link: "cunard.com" },
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // The title is required, though not marked so: the profile's, where it has one, as the global
    // question picks it on the page, else the user's.
    if (!ctx.profile.namePrefix && !(await ctx.cdp.evaluate<string>(`document.querySelector('input[name="title"]')?.value ?? ""`))) {
      await ctx.handOff('Please choose your Title (Dr., Miss, Mr., Mrs., Ms. or Mstr.) at the top of the form, then click Continue.');
    }
    return fillSteps(ctx, { next: /^continue$/i, submit: /^create (my |your )?account$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
