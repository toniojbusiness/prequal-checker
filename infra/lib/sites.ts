import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * What the backend protects (Phase 6, docs/api-contract.md): POST /profiles/claim, the plan's
 * people, today; GET /sites, the signed site catalog for a device holding the session, comes with
 * step 5.
 */
export class Sites extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data }) {
    super(scope, id);
    const { api, data } = props;
    // Reads the account's partition and its plan (seeding it the first time); claims a person (a
    // transaction of a put and an update), keyed with the fingerprint secret.
    const claim = new BackendFunction(this, "Claim", {
      ...props,
      handler: "profilesClaim",
      description: "POST /profiles/claim: claims a person against the plan's",
      environment: { TABLE_NAME: data.table.tableName, FINGERPRINT_SECRET_ARN: data.fingerprintSecret.secretArn },
    });
    data.grant(claim.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    data.fingerprintSecret.grantRead(claim.role);
    api.route("POST", "/profiles/claim", claim.function);
  }
}
