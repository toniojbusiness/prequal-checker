import { magentoSignup } from "./families/magento";

/** Frontier Co-op (spices and herbs), on Magento, whose account its Simply Organic store shares: its form adds an optional phone. */
export default { ...magentoSignup("frontiercoop-signup", "Frontier Co-op (and Simply Organic)", "https://www.frontiercoop.com/customer/account/create/"), category: "retail-food" };
