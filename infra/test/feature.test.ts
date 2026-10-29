import { App, Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { AttributeType, Table } from "aws-cdk-lib/aws-dynamodb";
import { type IRole, PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { LogGroup } from "aws-cdk-lib/aws-logs";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import assert from "node:assert/strict";
import { test } from "node:test";
import { InlineRole } from "../lib/feature.ts";

test("an InlineRole holds, as its one inline policy grants, the statements a Role's policy beside it would: the same grants, the same document, and no AWS::IAM::Policy", () => {
  const stack = new Stack(new App(), "Roles");
  const table = new Table(stack, "Table", { partitionKey: { name: "pk", type: AttributeType.STRING } });
  const secret = new Secret(stack, "Secret");
  const logs = new LogGroup(stack, "Logs");
  const grant = (role: IRole) => {
    logs.grantWrite(role);
    table.grant(role, "dynamodb:Query", "dynamodb:GetItem");
    table.grantReadData(role);
    secret.grantRead(role);
    role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: ["*"] }));
  };
  const props = { assumedBy: new ServicePrincipal("lambda.amazonaws.com") };
  const separate = new Role(stack, "Separate", props);
  const inline = new InlineRole(stack, "Inline", props);
  grant(separate);
  grant(inline);

  const resources = Template.fromStack(stack).toJSON().Resources as Record<string, { Type: string; Properties: Record<string, any> }>;
  const id = (role: Role) => stack.getLogicalId(role.node.defaultChild as never);
  const policies = Object.values(resources).filter((r) => r.Type === "AWS::IAM::Policy");
  assert.equal(policies.length, 1, "the Role's alone");
  assert.deepEqual(policies[0]!.Properties.Roles, [{ Ref: id(separate) }]);
  assert.equal(resources[id(separate)]!.Properties.Policies, undefined);
  const own = resources[id(inline)]!.Properties.Policies;
  assert.deepEqual(own.map((p: { PolicyName: string }) => p.PolicyName), ["grants"]);
  assert.deepEqual(own[0].PolicyDocument, policies[0]!.Properties.PolicyDocument);
  assert.ok(own[0].PolicyDocument.Statement.length >= 4);
});
