import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The signed-in account (docs/api-contract.md): GET /me, who the caller is and whether they
 * accepted the current terms, with where the terms' documents are (`downloadsUrl`, the stack's
 * distribution, under which config/terms.json places them), and POST /terms, which records an
 * acceptance. The first functions to use the table, each granted only the calls it makes on it.
 */
export class Account extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; downloadsUrl: string }) {
    super(scope, id);
    const { api, data } = props;
    const environment = { TABLE_NAME: data.table.tableName };

    const me = new BackendFunction(this, "Me", { ...props, handler: "me", description: "GET /me: the signed-in caller and their account", environment: { ...environment, DOWNLOADS_URL: props.downloadsUrl } });
    data.grant(me.role, "dynamodb:GetItem");
    api.route("GET", "/me", me.function);

    // Reads the account to answer a repeat acceptance as the first; writes the record and the account in one transaction.
    const terms = new BackendFunction(this, "Terms", { ...props, handler: "terms", description: "POST /terms: the caller accepts the current terms", environment });
    data.grant(terms.role, "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    api.route("POST", "/terms", terms.function);
  }
}
