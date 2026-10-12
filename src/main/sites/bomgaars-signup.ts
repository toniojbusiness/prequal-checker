import { magentoSignup } from "./families/magento";

/**
 * Bomgaars (farm and ranch supply), on Magento: its boxes are drawn over hidden inputs a click
 * can't reach, so its required privacy-policy box (Amasty's) is ticked, and its marketing-emails
 * box, which the store ticks, unticked, in the page itself. Its SMS box is left unticked.
 */
export default {
  ...magentoSignup("bomgaars-signup", "Bomgaars", "https://www.bomgaars.com/customer/account/create/", {
    prepare: async ({ cdp }) => {
      await cdp.waitUntil(`!!document.querySelector('input[name="is_subscribed"]')`, 20_000, "the form's boxes");
      await cdp.evaluate(`(b => b && b.checked && b.click())(document.querySelector('input[name="is_subscribed"]'))`);
      // Amasty draws its privacy box after the form.
      await cdp.waitUntil(`!!document.querySelector('input[name^="amccpa_agreement"]')`, 20_000, "the privacy-policy box");
      await cdp.evaluate(`document.querySelectorAll('input[name^="amccpa_agreement"]').forEach((b) => { if (!b.checked) b.click(); })`);
    },
  }),
  category: "retail-tools",
};
