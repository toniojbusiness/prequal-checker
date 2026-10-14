import assert from "node:assert/strict";
import { test } from "node:test";
import { DATA_RESOURCES } from "../lib/backendStack.ts";
import { refusals, summary } from "../scripts/changeSet.ts";

const change = (LogicalResourceId: string, Action: string, Replacement?: string) => ({ LogicalResourceId, Action, ResourceType: "AWS::Some::Thing", ...(Replacement ? { Replacement } : {}) });

test("a deploy from GitHub Actions refuses to replace or remove the environment's data, and only that", () => {
  for (const id of DATA_RESOURCES) {
    assert.equal(refusals([change(id, "Modify", "True")]).length, 1, `${id} replaced`);
    assert.equal(refusals([change(id, "Modify", "Conditional")]).length, 1, `${id} perhaps replaced`);
    assert.equal(refusals([change(id, "Remove")]).length, 1, `${id} removed`);
    assert.deepEqual(refusals([change(id, "Modify", "False")]), [], `${id} updated in place`);
  }
  assert.deepEqual(refusals([change("UserPool", "Modify", "True")]), ["UserPool (AWS::Some::Thing): replaced"]);
  // Functions, roles and routes come and go with the code.
  assert.deepEqual(refusals([change("HealthFunction", "Modify", "True"), change("OldRoute", "Remove"), change("NewThing", "Add")]), []);
});

test("the change set is summarized as a table, or as none", () => {
  assert.match(summary("PrequalChecker-dev", []), /No changes/);
  assert.match(summary("PrequalChecker-dev", [change("Table", "Modify", "False")]), /\| Modify \| Table \| AWS::Some::Thing \| False \|/);
});
