import type { SignupAdapter } from "../adapters/types";
import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * Fenty Beauty runs Shopify's customer accounts on Shopify's own host: the account drawer's "SIGN
 * IN OR SIGN UP" opens /customer_authentication/login, which redirects to the email page at
 * shopify.com/authentication/34134589485/login, so shopify.com is allowed too. The store's
 * /account still leads to the old password sign-in page, whose /account/register only returns
 * to the home page, so the run starts at the new sign-in instead.
 */
export default {
  ...shopifyAccountsSignup("fentybeauty-signup", "Fenty Beauty", "fentybeauty.com", "shopify.com"),
  startUrl: "https://fentybeauty.com/customer_authentication/login",
  allowedDomains: ["fentybeauty.com", "shopify.com", "shop.app"],
} satisfies SignupAdapter;
