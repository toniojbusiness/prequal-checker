import { shopifyAccountsSignup } from "./families/shopify-accounts";

// Reebok US runs on Shopify (abg-reebok-store.myshopify.com); the redirect to shop.app seen in the
// first probe is the Shop-session check every store makes.
export default shopifyAccountsSignup("reebok-signup", "Reebok", "reebok.com", "account.reebok.com");
