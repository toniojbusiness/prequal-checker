import { magentoSignup } from "./families/magento";

/** AccuQuilt (fabric cutters; June Tailor's store too), on Magento: its "AQ Circle" account form adds an optional birthday. */
export default { ...magentoSignup("accuquilt-signup", "AccuQuilt", "https://www.accuquilt.com/customer/account/create/"), category: "retail-hobbies" };
