import { magentoSignup } from "./families/magento";

/** Directron (computers, parts and electronics, Houston), on Magento 1 without a CAPTCHA, set to confirm accounts by an emailed link: its create form's button reads "Submit". */
export default {
  ...magentoSignup("directron-signup", "Directron", "https://www.directron.com/customer/account/create/", { submit: /^submit$/i, confirmLink: true }),
  category: "retail-electronics",
};
