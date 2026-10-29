import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * Berkshire Mountain Bakery (sourdough bakery, Housatonic, Massachusetts) moved from WooCommerce
 * to Shopify's new customer accounts, at account.berkshiremountainbakery.com (October 2026).
 */
export default { ...shopifyAccountsSignup("berkshiremountainbakery-signup", "Berkshire Mountain Bakery", "berkshiremountainbakery.com", "account.berkshiremountainbakery.com"), category: "retail-food" };
