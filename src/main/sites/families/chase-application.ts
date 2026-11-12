import { fillApplication } from "../../adapters/kit/application";
import type { HardPullAdapter } from "../../adapters/types";

/**
 * Chase's credit card applications, as a guest (each card's page on creditcards.chase.com, "Apply as
 * a guest"): one long page of Chase's design-system web components in shadow roots, the platform its
 * pre-approval form runs on (chase.ts), with personal info, identification (the SSN among it),
 * contact, address and income above its terms and "Submit". `sourceCode` is the card's, from its
 * page's link. The page loads its fraud checks from other hosts before it draws its form, so a test
 * run of it needs them (no --first-party-only). Filled up to its Submit, for the user to review and
 * submit; never submitted by the app.
 */
export function chaseApplication(id: string, name: string, sourceCode: string): HardPullAdapter {
  return {
    kind: "hardpull",
    id,
    name,
    startUrl: `https://secure.chase.com/web/oao/application/card?sourceCode=${sourceCode}&action=guest#/origination/cardDetails/index/index;cellCode=61DS;combo=N`,
    allowedDomains: ["chase.com"],
    fill: (ctx) => fillApplication(ctx),
  };
}
