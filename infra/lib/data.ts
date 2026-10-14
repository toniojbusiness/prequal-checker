import { AttributeType, BillingMode, type CfnTable, Table } from "aws-cdk-lib/aws-dynamodb";
import { type IGrantable, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import type { FeatureProps } from "./feature.ts";

/**
 * The accounts' data: one table for every kind of item, keyed as docs/aws-architecture.md lays
 * out ("DynamoDB design"). Each feature is granted its own access to it.
 */
export class Data extends Construct {
  readonly table: Table;

  constructor(scope: Construct, id: string, { config, prefix }: FeatureProps) {
    super(scope, id);
    this.table = new Table(this, "Table", {
      tableName: prefix,
      partitionKey: { name: "PK", type: AttributeType.STRING },
      sortKey: { name: "SK", type: AttributeType.STRING },
      // On demand, and encrypted at rest with a key AWS owns (the default, at no cost).
      billingMode: BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: config.pointInTimeRecovery },
      deletionProtection: config.deletionProtection,
      removalPolicy: config.dataRemovalPolicy,
      // Items that only matter for a while (a device code, a session lease, a webhook's event id) go by themselves.
      timeToLiveAttribute: "expiresAt",
    });
    // Looking items up by something other than their owner: a device by its installation, an account by the payment provider's customer.
    this.table.addGlobalSecondaryIndex({
      indexName: "GSI1",
      partitionKey: { name: "GSI1PK", type: AttributeType.STRING },
      sortKey: { name: "GSI1SK", type: AttributeType.STRING },
    });
    // Its logical id is fixed, apart from where the construct sits: a changed one would make
    // CloudFormation create a new, empty table.
    (this.table.node.defaultChild as CfnTable).overrideLogicalId("Table");
  }

  /**
   * Lets `grantee` (a function's role) make exactly these calls (`dynamodb:GetItem`, ...) on the
   * table's items, and no other: not its index, a scan, or a delete unless named.
   */
  grant(grantee: IGrantable, ...actions: `dynamodb:${string}`[]): void {
    grantee.grantPrincipal.addToPrincipalPolicy(new PolicyStatement({ actions, resources: [this.table.tableArn] }));
  }
}
