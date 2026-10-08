import { clickButton, fillSteps } from "./stepFiller";
import type { Adapter } from "./types";

// Carvana's auto loan pre-qualification opens as a dialog over its Financing page.
export const carvana: Adapter = {
  id: "carvana",
  name: "Carvana",
  startUrl: "https://www.carvana.com/financing",
  allowedDomains: ["carvana.com"],
  softPullPhrases: ["no hit to your credit", "no impact to your credit score"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^get pre-?qualified today$/i);
    await clickButton(ctx.cdp, /^get pre-?qualified$/i);
    return fillSteps(ctx, {
      next: /^next$/i,
      submit: /get (my )?(terms|pre-?qualified)|see (my )?terms|submit/i,
      maxSteps: 16,
    });
  },
};
