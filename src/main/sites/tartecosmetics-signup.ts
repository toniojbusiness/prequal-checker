import type { SignupAdapter } from "../adapters/types";
import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * Tarte (its free tarte VIP rewards) keeps Shopify's customer accounts on shopify.com: /account
 * (and its "Join Now" link, /account/register) redirects to the "sign in or create an account"
 * email page at shopify.com/authentication/89849724950/login. The store has no www host. The
 * "By signing up for emails" box is left as it is.
 */
export default {
  ...shopifyAccountsSignup("tartecosmetics-signup", "Tarte", "tartecosmetics.com", "shopify.com", "89849724950"),
  startUrl: "https://tartecosmetics.com/account",
  // Seen in a real run: the code comes from tarte.com, not the store's own domain.
  emailed: { from: ["tartecosmetics.com", "tarte.com", "shopifyemail.com"] },
} satisfies SignupAdapter;
