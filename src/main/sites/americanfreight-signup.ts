import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * American Freight's site still sells (products in stock and a store finder when mapped). It
 * keeps Shopify's customer accounts on shopify.com: /account redirects to the "Sign in or create
 * an account" email page at shopify.com/authentication/83310674170/login. The "Email me with news
 * and offers" box is left as it is.
 */
export default shopifyAccountsSignup("americanfreight-signup", "American Freight", "americanfreight.com", "shopify.com", "83310674170");
