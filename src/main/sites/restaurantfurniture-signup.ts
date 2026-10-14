import { magentoSignup } from "./families/magento";

/**
 * Restaurant-Furniture.com (tables, chairs, booths and bar stools, Chicago), on Magento 1 without
 * a CAPTCHA: its create form's button reads "Submit".
 */
export default {
  ...magentoSignup("restaurantfurniture-signup", "Restaurant-Furniture.com", "https://www.restaurant-furniture.com/customer/account/create/", { submit: /^submit$/i }),
  category: "retail-home",
};
