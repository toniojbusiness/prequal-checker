import type { UpgradeAction, UpgradeView } from "../../shared/types";

/** Until Stripe's checkout is in (step 8 of the captain's list), every button says this in its place. */
export const SUBSCRIPTIONS_SOON: UpgradeView = { open: false, message: "Subscriptions open soon" };

/**
 * The one place the app's Upgrade, Subscribe, Resubscribe and Fix payment buttons lead: Stripe
 * Checkout to subscribe or upgrade, and its Customer Portal to keep a cancelled subscription or
 * change the card (POST /billing/checkout and /billing/portal, docs/api-contract.md, Phase 8),
 * opened in the browser. Payment never happens in the app, and nothing here unlocks anything: the
 * backend's GET /me says what the account has once Stripe's webhook told it.
 *
 * Not open yet: until step 8 fills it in, the buttons show "Subscriptions open soon" in their place.
 */
export class UpgradeService {
  /** Whether the buttons can do anything yet. */
  view(): UpgradeView {
    return SUBSCRIPTIONS_SOON;
  }

  /** Opens what `action` asks for in the browser; until subscriptions open, says so. */
  async start(_action: UpgradeAction): Promise<UpgradeView> {
    return SUBSCRIPTIONS_SOON;
  }
}
