import { magentoSignup } from "./families/magento";

/** Golfposer (golf clothing), on Magento: its marketing-emails box is unticked if the site ticks it. */
export default { ...magentoSignup("golfposer-signup", "Golfposer", "https://www.golfposer.com/customer/account/create/"), category: "retail-apparel" };
