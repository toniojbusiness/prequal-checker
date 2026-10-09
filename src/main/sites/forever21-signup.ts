import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * Forever 21's US online store still sells after the 2025 store closures (Brands Online, LLC,
 * on Shopify, in USD) and keeps Shopify's customer accounts on shopify.com: /account redirects
 * to the email page at shopify.com/authentication/70278479906/login.
 */
export default shopifyAccountsSignup("forever21-signup", "Forever 21", "forever21.com", "shopify.com", "70278479906");
