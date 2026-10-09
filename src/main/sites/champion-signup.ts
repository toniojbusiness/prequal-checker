import { shopifyAccountsSignup } from "./families/shopify-accounts";

// Champion's store account is free. Its "Authentic Membership" is a separate paid Shop Pay
// subscription (a free trial that needs a payment method), which the run never starts.
export default shopifyAccountsSignup("champion-signup", "Champion", "champion.com", "account.champion.com");
