import type { SignupAdapter } from "../adapters/types";
import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * Rare Beauty runs Shopify's customer accounts on Shopify's own host rather than an account
 * domain of its own: /account redirects to shopify.com/31411437703/account, whose email page is
 * shopify.com/authentication/31411437703/login. So shopify.com is allowed too.
 */
export default {
  ...shopifyAccountsSignup("rarebeauty-signup", "Rare Beauty", "rarebeauty.com", "shopify.com"),
  allowedDomains: ["rarebeauty.com", "shopify.com", "shop.app"],
} satisfies SignupAdapter;
