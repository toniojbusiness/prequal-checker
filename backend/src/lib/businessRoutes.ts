import { json, type Response } from "./http.ts";
import type { Log } from "./log.ts";
import type { PaymentProvider } from "./payments.ts";
import { stripeFromEnvironment } from "./stripe.ts";
import { testerDeps, type TesterRouteOptions } from "./testers.ts";

/**
 * What the owner's Business routes (docs/api-contract.md, the /admin/business routes; business.ts)
 * share: the testers' clock, user pool and log, and the payment provider, which holds each
 * account's own price.
 */

/** What the Business routes are given. Tests give their own. */
export interface BusinessRouteOptions extends TesterRouteOptions {
  provider?: PaymentProvider;
}

/** `options` with the infrastructure's for what it doesn't give, each made only when first used. */
export function businessDeps(options: BusinessRouteOptions) {
  return { ...testerDeps(options), provider: () => options.provider ?? stripeFromEnvironment() };
}

/** The 404 for a user id the owner never invited to Business. */
export function noBusiness(): Response {
  return json(404, { error: "business_not_found" });
}

/**
 * Archives a Business price no checkout may be made of any more (one replaced, or an ended
 * invitation's). A failure is logged, not answered: the invitation the price was for no longer
 * offers it, so the checkout route never uses it.
 */
export async function retire(provider: PaymentProvider, priceId: string, log: Log): Promise<void> {
  try {
    await provider.archivePrice(priceId);
  } catch (err) {
    log.warn("business price not archived", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  }
}
