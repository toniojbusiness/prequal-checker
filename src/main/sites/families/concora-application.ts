import { fillApplication } from "../../adapters/kit/application";
import type { HardPullAdapter } from "../../adapters/types";

/**
 * Concora Credit's card applications (Destiny, Indigo, Milestone), one site per card with the
 * same application at /apply-form, which the card's home page links as "Apply Now". Each says
 * there is no impact to the credit score only if the application is not approved: approval makes a
 * hard inquiry, so it is an application, with no pre-qualification step. Filled up to the step
 * that may send it, for the user to review and submit; never submitted by the app.
 */
export function concoraApplication(id: string, name: string, domain: string): HardPullAdapter {
  return {
    kind: "hardpull",
    id,
    name,
    startUrl: `https://www.${domain}/apply-form`,
    allowedDomains: [domain],
    fill: (ctx) => fillApplication(ctx),
  };
}
