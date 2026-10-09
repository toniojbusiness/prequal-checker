import { shopifyAccountsSignup } from "./families/shopify-accounts";

// Zulily now runs on Shopify: www.zulily.com/account redirects to account.zulily.com's "Sign in or
// create an account" email page. Its own account, not the Beyond login Overstock and Bed Bath &
// Beyond share. The "Email me with news and offers" box starts unticked and is left so.
export default shopifyAccountsSignup("zulily-signup", "Zulily", "zulily.com", "account.zulily.com");
