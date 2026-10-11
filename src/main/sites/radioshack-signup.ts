import { clickButtonIfShown } from "../adapters/kit/popups";
import { magentoSignup } from "./families/magento";

/** RadioShack, on Magento: its cookie dialog, which holds the keyboard focus until answered, offers only "Agree"; its form also requires a date of birth. */
export default magentoSignup("radioshack-signup", "RadioShack", "https://www.radioshack.com/customer/account/create/", {
  prepare: async ({ cdp }) => void (await clickButtonIfShown(cdp, /^agree$/i, 8000)),
});
