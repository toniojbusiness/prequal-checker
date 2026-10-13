import { magentoSignup } from "./families/magento";

/** Danner (boots), on Magento without reCAPTCHA: its "Become A Member" form reads "Sign Up" (not the footer newsletter's); its birthday box is left unticked. */
export default { ...magentoSignup("danner-signup", "Danner", "https://www.danner.com/customer/account/create/", { submit: /^sign up$/i }), category: "retail-apparel" };
