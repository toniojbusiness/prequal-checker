import { magentoSignup } from "./families/magento";

/** Martin Music (guitar and music store, Memphis), on Magento 1 without a CAPTCHA: its create form's button reads "Register". */
export default {
  ...magentoSignup("martinmusic-signup", "Martin Music", "https://www.martinmusicguitar.com/customer/account/create/", { submit: /^register$/i }),
  category: "retail-hobbies",
};
