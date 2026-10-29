import { shopifyAccountsSignup } from "./families/shopify-accounts";

/**
 * Todd Shelton moved its own sign-up form to Shopify's new customer accounts, at
 * account.toddshelton.com (October 2026): its /profile sends a visitor on to the email page.
 */
export default shopifyAccountsSignup("toddshelton-signup", "Todd Shelton", "toddshelton.com", "account.toddshelton.com");
