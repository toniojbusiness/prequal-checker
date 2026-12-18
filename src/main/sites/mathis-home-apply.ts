import { synchronyApplicationFrom } from "./families/synchrony-application";

/**
 * The Mathis Home (Mathis Brothers) Credit Card's application, which Synchrony issues: Mathis
 * Home's financing options page builds its "APPLY NOW" link to etail.mysynchrony.com, which the
 * run opens (the first one, the card for online and in-store use).
 */
export default synchronyApplicationFrom("mathis-home-apply", "Mathis Home Credit Card (Mathis Brothers)", "https://www.mathishome.com/financing-and-leasing-purchase-options/financing-options.html", "mathishome.com");
