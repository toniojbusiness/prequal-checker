import { magentoSignup } from "./families/magento";

/** SoCal Surf Shop (a surf shop, Southern California), on Magento: its create button reads "Submit". */
export default {
  ...magentoSignup("socal-surf-shop-signup", "SoCal Surf Shop", "https://socalsurfshop.com/customer/account/create/", { submit: /^submit$/i }),
  category: "retail-sports",
};
