import { magentoSignup } from "./families/magento";

/** Van Engelen (wholesale flower bulbs), on Magento: its form adds an optional middle initial. */
export default { ...magentoSignup("vanengelen-signup", "Van Engelen", "https://www.vanengelen.com/customer/account/create/"), category: "retail-home" };
