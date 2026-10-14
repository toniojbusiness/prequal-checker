import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The signed-in account (docs/api-contract.md): GET /me, who the caller is, their terms (with where
 * the documents are: `downloadsUrl`, the stack's distribution, under which config/terms.json places
 * them), their account's state, trial and plan, starting the trial; and POST /terms, which records
 * an acceptance. Each function is granted only the calls it makes on the table.
 */
export class Account extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; downloadsUrl: string }) {
    super(scope, id);
    const { api, data } = props;
    const environment = { TABLE_NAME: data.table.tableName };

    // Queries the account's partition and reads its plan; seeds a plan's item the first time,
    // starts the trial (its TRIAL item and the computer's claim, one transaction of two puts), with
    // the computer keyed by the fingerprint secret, and sets the account's profile salt (an update).
    const me = new BackendFunction(this, "Me", {
      ...props,
      handler: "me",
      description: "GET /me: the signed-in caller and their account",
      environment: { ...environment, DOWNLOADS_URL: props.downloadsUrl, FINGERPRINT_SECRET_ARN: data.fingerprintSecret.secretArn },
    });
    data.grant(me.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    data.fingerprintSecret.grantRead(me.role);
    api.route("GET", "/me", me.function);

    // Reads the account to answer a repeat acceptance as the first; writes the record and the account in one transaction.
    const terms = new BackendFunction(this, "Terms", { ...props, handler: "terms", description: "POST /terms: the caller accepts the current terms", environment });
    data.grant(terms.role, "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    api.route("POST", "/terms", terms.function);
  }
}
