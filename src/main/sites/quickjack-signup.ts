import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * QuickJack (portable car lifts) moved from Magento to Shopify's customer accounts on shopify.com
 * (October 2026): its own /account/profile sends a visitor on to the email page.
 */
export default { ...shopifyAccountsSignup("quickjack-signup", "QuickJack", "quickjack.com", "shopify.com", "77498482934"), category: "retail-tools" };
