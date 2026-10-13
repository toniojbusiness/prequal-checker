import { bigcommerceSignup } from "./families/bigcommerce";

/** DailySteals (daily-deal electronics and home store), on BigCommerce. */
export default { ...bigcommerceSignup("dailysteals-signup", "DailySteals", "dailysteals.com", "https://dailysteals.com/login.php?action=create_account"), category: "retail-electronics" };
