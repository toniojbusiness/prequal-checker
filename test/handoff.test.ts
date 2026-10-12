// The wording of a hand-off once a YOLO run parks it, where there is no Continue to click.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parkedReason } from "../src/main/adapters/guards";

const AGAIN = "Run it again to get back to this step.";

/** [a hand-off as a site or the step filler words it, what the parked run says] */
const REASONS: Array<[string, string]> = [
  ["The site is asking you to tick the CAPTCHA box. Tick it in the panel, then click Continue in the sidebar.", "The site is asking you to tick the CAPTCHA box. Tick it in the panel."],
  ["It needs Birthday month and Gender filled in. Then click Continue in the sidebar.", "It needs Birthday month and Gender filled in."],
  ["It needs Title filled in. Then click Continue.", "It needs Title filled in."],
  ["Levi's emailed you a verification code. Enter it in the panel and click its Continue, then click Continue here.", "Levi's emailed you a verification code. Enter it in the panel and click its Continue."],
  ["Gap's bot protection turned down the email lookup. Enter your email and click Continue in the panel, then click Continue in the sidebar.", "Gap's bot protection turned down the email lookup. Enter your email and click Continue in the panel."],
  ['Please tick the CAPTCHA box, then click Continue in the sidebar, and I\'ll click "Create account".', "Please tick the CAPTCHA box."],
  ["Fix anything it highlighted and click APPLY NOW; once its next page shows, click Continue in the sidebar.", "Fix anything it highlighted and click APPLY NOW."],
  ["Check it, then click its button yourself. If that button submits the application, you're done; otherwise, once the next page shows, click Continue in the sidebar.", "Check it, then click its button yourself. If that button submits the application, you're done."],
  ["Enter that yourself in the panel; if there is more of the application after it, click Continue in the sidebar once it shows.", "Enter that yourself in the panel."],
  ["Choose text or email, click Next, and enter the code it sends. Once its next page shows, click Continue in the sidebar.", "Choose text or email, click Next, and enter the code it sends."],
  ['Please choose your Title (Dr., Miss, Mr., Mrs., Ms. or Mstr.) at the top of the form, then click Continue.', "Please choose your Title (Dr., Miss, Mr., Mrs., Ms. or Mstr.) at the top of the form."],
  ["Stopped on a page with no questions I recognise", "Stopped on a page with no questions I recognise."],
];

for (const [reason, kept] of REASONS) {
  test(`parked: ${reason}`, () => {
    const parked = parkedReason(reason);
    assert.equal(parked, `${kept} ${AGAIN}`);
    assert.doesNotMatch(parked, /click Continue(?! in the panel)/);
  });
}
