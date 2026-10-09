import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * e.l.f. Cosmetics (its free Beauty Squad rewards) keeps Shopify's customer accounts on
 * shopify.com: /account redirects to the "Join or sign in to e.l.f. Beauty Squad" email page at
 * shopify.com/authentication/66122514520/login. The "Sign up to receive emails" box is left as
 * it is.
 */
export default shopifyAccountsSignup("elfcosmetics-signup", "e.l.f. Cosmetics", "elfcosmetics.com", "shopify.com", "66122514520");
