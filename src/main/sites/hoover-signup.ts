import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * Hoover keeps Shopify's customer accounts on shopify.com: www.hoover.com/account redirects,
 * through hoover.com, to the passwordless "Sign in" email page at
 * shopify.com/authentication/48424288407/login. "Email me with news and offers" is left as it is.
 */
export default shopifyAccountsSignup("hoover-signup", "Hoover", "hoover.com", "shopify.com", "48424288407");
