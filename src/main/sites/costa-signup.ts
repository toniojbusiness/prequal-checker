import { clickButton, fillSteps, scanPage } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * A Costa account is a C|Club profile, which is free. "Sign up" on the C|Club page opens
 * "Create your C|Club Profile" in a side drawer: name, country of residence, birthday, phone
 * prefix and mobile number, email, and two consents (special information and promotions, and
 * analysis of consumption habits), which stay as they are. Its Subscribe registers the profile
 * (the drawer's own button, not a newsletter's: the newsletter lives elsewhere on the site), and
 * the site then emails a link for creating the password. Continuing accepts the privacy policy.
 * Once it is sent, Gmail opens the emailed link in the panel (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "costa-signup",
  name: "Costa Cruises",
  startUrl: "https://www.costacruises.com/c-club.html",
  allowedDomains: ["costacruises.com"],
  // Seen in a real run: the link comes from Costa's Italian domain, costa.it.
  emailed: { from: ["costacruises.com", "costa.it"], link: "costacruises.com" },
  async fill(ctx) {
    const { cdp } = ctx;
    await clickButton(cdp, /^sign up$/i, 30_000);
    // The drawer slides in over the login drawer, whose email and password boxes stay reachable
    // until it has opened: wait until only the registration form is.
    const deadline = Date.now() + 15_000;
    for (;;) {
      const names = (await scanPage(cdp)).fields.map((f) => f.name);
      if (names.includes("firstName") && !names.includes("password")) break;
      if (Date.now() > deadline) throw new Error("Costa's C|Club sign-up drawer didn't open");
      await cdp.sleep(250);
    }
    // One drawer, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^subscribe$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
