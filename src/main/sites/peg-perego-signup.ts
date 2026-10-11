import { magentoSignup } from "./families/magento";

/** Peg Perego, on Magento: its required consent to the use of the data "for the creation of the Account", whose label is links, is ticked by its own box; its marketing and profiling consents are left. */
export default magentoSignup("peg-perego-signup", "Peg Perego", "https://www.pegperego.com/en_us/baby/customer/account/create/", { terms: 'input[name="privacy_policy"]' });
