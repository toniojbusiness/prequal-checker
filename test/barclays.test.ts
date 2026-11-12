// Barclays' co-brand pre-qualification (src/main/sites/families/barclays.ts): its two boxes beside
// Submit, which Submit waits on, are ticked: the credit inquiry authorization where the profile
// agrees, and the electronic delivery consent, by its label where it has one (Breeze Easy, from
// 2026-11) and by its id otherwise, also while its section is folded away.
import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, type FieldInfo } from "../src/main/adapters/questions";
import { QUESTIONS, TICK_DELIVERY_CONSENT } from "../src/main/sites/families/barclays";

function checkbox(label: string): FieldInfo {
  return { control: "checkbox", inputType: "checkbox", label, question: "", haystack: label.toLowerCase() };
}

test("the electronic delivery box is ticked by its own paragraph, as Breeze Easy labels it", () => {
  const breeze = checkbox(
    "By selecting “Submit,” I agree to receive any required notices or disclosures related to this pre-qualification request electronically, through an internet-based portal, a link to which will be emailed to me.",
  );
  const question = classify(breeze, QUESTIONS);
  assert.equal(question?.id, "paperless");
  assert.deepEqual(question?.answer({} as never, breeze), { kind: "check" });
});

test("the credit inquiry box is still the credit report consent", () => {
  assert.equal(classify(checkbox("Credit inquiry authorization checkbox"), QUESTIONS)?.id, "creditReportConsent");
});

/** Runs the page script against a stand-in document holding `box` (or none). */
function tick(box: { type: string; checked: boolean; disabled: boolean; shown: boolean } | null): { ticked: boolean; clicks: number } {
  let clicks = 0;
  const element = box && {
    type: box.type,
    checked: box.checked,
    disabled: box.disabled,
    getClientRects: () => (box.shown ? [{}] : []),
    click() {
      clicks++;
      this.checked = !this.checked;
    },
  };
  const document = { getElementById: (id: string) => (id === "preQualElectronicDeliveryConsent" ? element : null) };
  const ticked = new Function("document", `return ${TICK_DELIVERY_CONSENT}`)(document) as boolean;
  return { ticked, clicks };
}

test("the unlabelled delivery box is ticked by its id, shown or folded away", () => {
  assert.deepEqual(tick({ type: "checkbox", checked: false, disabled: false, shown: true }), { ticked: true, clicks: 1 });
  assert.deepEqual(tick({ type: "checkbox", checked: false, disabled: false, shown: false }), { ticked: true, clicks: 1 });
});

test("a delivery box already ticked, disabled or missing is left alone", () => {
  assert.deepEqual(tick({ type: "checkbox", checked: true, disabled: false, shown: true }), { ticked: false, clicks: 0 });
  assert.deepEqual(tick({ type: "checkbox", checked: false, disabled: true, shown: true }), { ticked: false, clicks: 0 });
  assert.deepEqual(tick(null), { ticked: false, clicks: 0 });
});

test("the delivery box is ticked by its id wherever it shows, labelled or not, and the credit box is not taken for it", () => {
  const box: FieldInfo = { control: "checkbox", inputType: "checkbox", label: "Electronic Delivery Consent checkbox", question: "", haystack: "electronic delivery consent checkbox | prequalelectronicdeliveryconsent" };
  assert.equal(classify(box, QUESTIONS)?.id, "paperless");
  const unlabelled: FieldInfo = { ...box, label: "", haystack: "prequalelectronicdeliveryconsent" };
  assert.equal(classify(unlabelled, QUESTIONS)?.id, "paperless");
  assert.equal(classify({ ...box, label: "Credit inquiry authorization checkbox", haystack: "credit inquiry authorization checkbox | creditinquiryauthorization" }, QUESTIONS)?.id, "creditReportConsent");
});
