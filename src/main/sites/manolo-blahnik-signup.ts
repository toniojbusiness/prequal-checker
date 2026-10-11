import { magentoSignup } from "./families/magento";

/** Manolo Blahnik, on Magento: its form also requires a phone, and "Register Account" creates the account. */
export default magentoSignup("manolo-blahnik-signup", "Manolo Blahnik", "https://www.manoloblahnik.com/us/customer/account/create/", { submit: /^register account$/i });
