import { shopifyAccountsSignup } from "./families/shopify-accounts";

// The storefront is its own app; Shopify runs checkout.bollandbranch.com and the accounts. No news-and-offers box.
export default shopifyAccountsSignup("boll-and-branch-signup", "Boll & Branch", "bollandbranch.com", "account.bollandbranch.com");
