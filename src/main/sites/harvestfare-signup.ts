import { freshopSignup } from "./families/freshop";

/** Harvest Fare (Maryland), on Freshop: its account page's "Create an account here" opens the create form. */
export default freshopSignup("harvestfare-signup", "Harvest Fare", "https://www.harvestfare.com/my-account", /create an account/i);
