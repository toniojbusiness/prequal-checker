import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";

/** An account's ACCOUNT item (docs/aws-architecture.md, "DynamoDB design"), as far as the backend reads it yet. */
export interface AccountItem {
  createdAt?: string;
  termsVersion?: string;
  termsAcceptedAt?: string;
}

/** A terms acceptance, as POST /terms records it. */
export interface Acceptance {
  version: string;
  /** The server's time, ISO 8601. */
  at: string;
  installationId: string | null;
  network: string | null;
}

/** The accounts in the table: what the routes read and write of them. */
export interface Accounts {
  /** The account's ACCOUNT item, read consistently (a write a moment ago is seen), or null before its first write. */
  account(userId: string): Promise<AccountItem | null>;
  /**
   * Records `acceptance`: its TERMS#<version> item, kept as the record, and the account's
   * termsVersion and termsAcceptedAt, making the ACCOUNT item the first time. A version already
   * accepted changes nothing. Resolves to when the version was accepted: `acceptance.at`, or the
   * first acceptance's time.
   */
  acceptTerms(userId: string, acceptance: Acceptance): Promise<string>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: GetCommand | TransactWriteCommand): Promise<unknown>;
}

export const accountKey = (userId: string) => ({ PK: `USER#${userId}`, SK: "ACCOUNT" });

/** The accounts in DynamoDB table `tableName`. */
export function tableAccounts(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): Accounts {
  const account = async (userId: string): Promise<AccountItem | null> => {
    const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: accountKey(userId), ConsistentRead: true }))) as { Item?: AccountItem };
    return Item ?? null;
  };
  return {
    account,
    async acceptTerms(userId, { version, at, installationId, network }) {
      try {
        // Both or neither: the record of this acceptance, and the account saying it accepted. Each
        // is conditional on this version not being accepted before, so a repeat writes nothing.
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Put: {
                  TableName: tableName,
                  Item: { PK: `USER#${userId}`, SK: `TERMS#${version}`, acceptedAt: at, ...(installationId ? { installationId } : {}), ...(network ? { network } : {}) },
                  ConditionExpression: "attribute_not_exists(PK)",
                },
              },
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  UpdateExpression: "SET termsVersion = :version, termsAcceptedAt = :at, createdAt = if_not_exists(createdAt, :at) ADD #version :one",
                  ConditionExpression: "attribute_not_exists(termsVersion) OR termsVersion <> :version",
                  ExpressionAttributeNames: { "#version": "version" },
                  ExpressionAttributeValues: { ":version": version, ":at": at, ":one": 1 },
                },
              },
            ],
          }),
        );
        return at;
      } catch (err) {
        if (!(err instanceof TransactionCanceledException) || !err.CancellationReasons?.some((reason) => reason.Code === "ConditionalCheckFailed")) throw err;
        const current = await account(userId);
        if (current?.termsVersion !== version || !current.termsAcceptedAt) throw new Error(`The terms ${version} were accepted before, but the account says ${current?.termsVersion ?? "none"}`);
        return current.termsAcceptedAt;
      }
    },
  };
}

let fromEnvironment: Accounts | undefined;

/** The accounts in the table the infrastructure names (TABLE_NAME), made at the first request. */
export function accountsFromEnvironment(env: NodeJS.ProcessEnv = process.env): Accounts {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to each function that reads the table");
  fromEnvironment = tableAccounts(env.TABLE_NAME);
  return fromEnvironment;
}
