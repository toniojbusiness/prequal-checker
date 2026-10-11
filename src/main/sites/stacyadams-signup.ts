import { weycoSignup } from "./families/weyco";

/**
 * Stacy Adams, on Weyco Group's storefront (see weycoSignup). Its panel's button reads "Continue",
 * and an account there also joins its email list ("Creating an account with Stacy Adams also
 * gives you access to exclusive previews and offers"), which can be left later.
 */
export default weycoSignup("stacyadams-signup", "Stacy Adams", "stacyadams.com", /^continue$/i);
