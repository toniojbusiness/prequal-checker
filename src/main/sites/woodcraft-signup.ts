import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * Woodcraft keeps Shopify's customer accounts on shopify.com: /account redirects to the
 * passwordless "Sign in or create an account" email page at
 * shopify.com/authentication/61617111178/login. "Email me with news and offers" is left as it is.
 */
export default shopifyAccountsSignup("woodcraft-signup", "Woodcraft", "woodcraft.com", "shopify.com", "61617111178");
