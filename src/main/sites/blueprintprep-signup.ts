import { clickButtonIfShown } from "../adapters/kit/popups";
import { magentoSignup } from "./families/magento";

/**
 * Blueprint Prep runs a Magento store (MCAT, LSAT and medical exam prep; courses are paid
 * separately). Its cookie notice covers the form until it is accepted (its only choice).
 */
export default {
  ...magentoSignup("blueprintprep-signup", "Blueprint Prep", "https://blueprintprep.com/customer/account/create/", {
    async prepare(ctx) {
      await clickButtonIfShown(ctx.cdp, /^accept( all)?( cookies)?$/i, 8_000);
    },
  }),
  category: "education",
};
