import { bigcommerceSignup } from "./families/bigcommerce";

/** The National Baseball Hall of Fame's store runs on BigCommerce (shop.baseballhall.org). */
export default {
  ...bigcommerceSignup("baseballhall-signup", "National Baseball Hall of Fame", "baseballhall.org", "https://shop.baseballhall.org/login.php?action=create_account"),
  category: "entertainment",
};
