import { magentoSignup } from "./families/magento";

/** Simply Organic (organic spices, a Frontier Co-op brand), on Magento without reCAPTCHA: its optional phone is left empty and its remote-assistance and newsletter boxes unticked. */
export default { ...magentoSignup("simplyorganic-signup", "Simply Organic", "https://www.simplyorganic.com/customer/account/create/"), category: "retail-food" };
