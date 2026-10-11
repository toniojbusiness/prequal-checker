import { clickButtonIfShown } from "../adapters/kit/popups";
import { magentoSignup } from "./families/magento";

/** Suncast, on Magento: its cookie notice is closed as it is ("Close notice"), and its form also requires a phone and a full address. */
export default magentoSignup("suncast-signup", "Suncast", "https://suncast.com/customer/account/create/", {
  prepare: async ({ cdp }) => void (await clickButtonIfShown(cdp, /^close notice$/i, 6000)),
});
