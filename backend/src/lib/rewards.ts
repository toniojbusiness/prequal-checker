import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { type CreditsItem, type PromotionItem, referralCodeKey, type ReferredItem, userKey, type Written } from "./accounts.ts";

/**
 * What referrals, referral credits and promo codes keep in the table (docs/aws-architecture.md,
 * "Promo codes and referrals"; referrals.ts, promotions.ts): the account each referral code names
 * (made with the ACCOUNT item's, accounts.ts), the friend's code an account entered and how it stands, the credits an account
 * earned and where they went, and the promo codes redeemed for OneProfile Run's runs, counted
 * against each code's most.
 */

export const referredKey = (userId: string) => ({ PK: userKey(userId), SK: "REFERRED" });
export const creditsKey = (userId: string) => ({ PK: userKey(userId), SK: "CREDITS" });
export const promotionKey = (userId: string, promotionCodeId: string) => ({ PK: userKey(userId), SK: `PROMOTION#${promotionCodeId}` });
/** A promo code's runs redeemed: its own partition, by Stripe's promotion code. */
export const promotionCountKey = (promotionCodeId: string) => ({ PK: `PROMO#${promotionCodeId}`, SK: "COUNT" });
/** A credit put on a Stripe invoice: in the account's runs partition (runs.ts), which the account's query never reads, as there is one a month. */
export const creditUseKey = (userId: string, invoiceId: string) => ({ PK: `RUNS#${userId}`, SK: `CREDITUSE#${invoiceId}` });
export const OWED_REFERRALS = "OWEDREFERRALS";
export const owedKey = (owed: Pick<OwedReferral, "paidAt" | "userId">) => ({ PK: OWED_REFERRALS, SK: `${owed.paidAt}#${owed.userId}` });

/** An OWEDREFERRALS item: an account whose referral's first payment was kept and whose referrer isn't credited yet, for the sweep to settle. */
export interface OwedReferral {
  userId: string;
  paidAt: string;
  /** Its time to live, in seconds since 1970: well after the sweep has settled it, should it be left. */
  expiresAt: number;
}

/** A CREDITUSE#<invoiceId> item: credits taken from the account's balance for a Pro or Business invoice, and once Stripe has them, its balance transaction. */
export interface CreditUse {
  invoiceId: string;
  customerId: string;
  cents: number;
  at: string;
  balanceTransactionId?: string;
}

/** A referral settled: its referrer credited `cents` (CREDITED), or not (REFUSED, `reason`), as of its first payment at `paidAt`. */
export interface ReferralSettlement {
  state: "CREDITED" | "REFUSED";
  reason?: string;
  at: string;
  paidAt: string;
  referrerId: string;
  cents: number;
}

export interface Rewards {
  /** The account whose referral code `code` is, or null for a code that is no account's. */
  referrerOf(code: string): Promise<string | null>;
  /** Puts the account's REFERRED item, if it has none: "conflict" where it has. */
  claimReferral(userId: string, referred: ReferredItem): Promise<Written>;
  /** Marks a PENDING referral's first payment kept at `at`, and owed for the sweep: "conflict" where it is marked already, settled, or there is none. */
  markReferralPaid(userId: string, at: string): Promise<Written>;
  /** Settles a PENDING referral (ReferralSettlement), crediting its referrer in the same transaction: "conflict" where it is settled already. */
  settleReferral(userId: string, settlement: ReferralSettlement): Promise<Written>;
  /** Up to `limit` of the referrals owed, their first payment oldest first. */
  owedReferrals(limit: number): Promise<OwedReferral[]>;
  /** Deletes an OWEDREFERRALS item left over from a referral settled already. */
  forgetOwed(owed: Pick<OwedReferral, "userId" | "paidAt">): Promise<void>;
  /** The account's CREDITS item, read consistently, or null. */
  credits(userId: string): Promise<CreditsItem | null>;
  /** What OneProfile Run's charge takes off: the account's credits and its promo codes, read consistently. */
  wallet(userId: string): Promise<{ credits: CreditsItem | null; promotions: PromotionItem[] }>;
  /** The credits taken for the invoice `invoiceId`, or null for none. */
  creditUse(userId: string, invoiceId: string): Promise<CreditUse | null>;
  /** Takes `use.cents` from the account's balance for an invoice, on condition it has them and none were taken for it: "conflict" otherwise. */
  useCredit(userId: string, use: CreditUse): Promise<Written>;
  /** Records the Stripe balance transaction that put the credits taken for an invoice on the customer's balance. */
  creditApplied(userId: string, invoiceId: string, balanceTransactionId: string): Promise<void>;
  /** Each promo code's runs redeemed (none: 0), by Stripe's promotion code id. */
  promotionRedemptions(promotionCodeIds: readonly string[]): Promise<Map<string, number>>;
  /**
   * The account redeems a promo code for its runs (its PROMOTION# item put), counted against the
   * code's most: `room` is how many more of its runs may be redeemed (the most, less Stripe's own
   * redemptions), null for no most. "redeemed_before" where the account redeemed it before,
   * "used_up" where it has no room left.
   */
  redeemPromotion(userId: string, promotion: PromotionItem, room: number | null): Promise<"redeemed" | "redeemed_before" | "used_up" | "conflict">;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: DeleteCommand | GetCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand): Promise<unknown>;
}

/** The rewards in DynamoDB table `tableName`. */
export function tableRewards(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): Rewards {
  const strip = <T>(item: Record<string, unknown> | undefined): T | null => {
    if (!item) return null;
    const { PK: _pk, SK: _sk, ...rest } = item;
    return rest as T;
  };
  const get = async <T>(key: { PK: string; SK: string }): Promise<T | null> => strip<T>(((await client.send(new GetCommand({ TableName: tableName, Key: key, ConsistentRead: true }))) as { Item?: Record<string, unknown> }).Item);
  const reasons = (err: unknown) => (err instanceof TransactionCanceledException ? (err.CancellationReasons ?? []) : null);
  const written = async (write: Promise<unknown>): Promise<Written> => {
    try {
      await write;
      return "written";
    } catch (err) {
      if ((err as { name?: string }).name === "ConditionalCheckFailedException") return "conflict";
      if (reasons(err)?.some((reason) => reason.Code === "ConditionalCheckFailed" || reason.Code === "TransactionConflict")) return "conflict";
      throw err;
    }
  };
  return {
    async referrerOf(code) {
      return (await get<{ userId?: string }>(referralCodeKey(code)))?.userId ?? null;
    },
    async claimReferral(userId, referred) {
      return written(client.send(new PutCommand({ TableName: tableName, Item: { ...referredKey(userId), ...referred }, ConditionExpression: "attribute_not_exists(PK)" })));
    },
    async markReferralPaid(userId, at) {
      const owed: OwedReferral = { userId, paidAt: at, expiresAt: Math.floor(Date.parse(at) / 1000) + 90 * 86_400 };
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName,
                  Key: referredKey(userId),
                  UpdateExpression: "SET paidAt = :at",
                  ConditionExpression: "#state = :pending AND attribute_not_exists(paidAt)",
                  ExpressionAttributeNames: { "#state": "state" },
                  ExpressionAttributeValues: { ":at": at, ":pending": "PENDING" },
                },
              },
              { Put: { TableName: tableName, Item: { ...owedKey(owed), ...owed } } },
            ],
          }),
        ),
      );
    },
    async settleReferral(userId, { state, reason, at, paidAt, referrerId, cents }) {
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName,
                  Key: referredKey(userId),
                  UpdateExpression: `SET #state = :state, settledAt = :at${reason ? ", #reason = :reason" : ""}`,
                  ConditionExpression: "#state = :pending",
                  ExpressionAttributeNames: { "#state": "state", ...(reason ? { "#reason": "reason" } : {}) },
                  ExpressionAttributeValues: { ":state": state, ":at": at, ":pending": "PENDING", ...(reason ? { ":reason": reason } : {}) },
                },
              },
              { Delete: { TableName: tableName, Key: owedKey({ userId, paidAt }) } },
              ...(state === "CREDITED"
                ? [
                    {
                      Update: {
                        TableName: tableName,
                        Key: creditsKey(referrerId),
                        UpdateExpression: "ADD balanceCents :cents, earnedCents :cents, referrals :one",
                        ExpressionAttributeValues: { ":cents": cents, ":one": 1 },
                      },
                    },
                  ]
                : []),
            ],
          }),
        ),
      );
    },
    async owedReferrals(limit) {
      const { Items } = (await client.send(new QueryCommand({ TableName: tableName, KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": OWED_REFERRALS }, Limit: limit }))) as { Items?: Record<string, unknown>[] };
      return (Items ?? []).flatMap((item) => strip<OwedReferral>(item) ?? []);
    },
    async forgetOwed(owed) {
      await client.send(new DeleteCommand({ TableName: tableName, Key: owedKey(owed) }));
    },
    async credits(userId) {
      return get<CreditsItem>(creditsKey(userId));
    },
    async wallet(userId) {
      const [credits, page] = await Promise.all([
        get<CreditsItem>(creditsKey(userId)),
        client.send(
          new QueryCommand({ TableName: tableName, KeyConditionExpression: "PK = :pk AND begins_with(SK, :promotion)", ExpressionAttributeValues: { ":pk": userKey(userId), ":promotion": "PROMOTION#" }, ConsistentRead: true }),
        ) as Promise<{ Items?: Record<string, unknown>[] }>,
      ]);
      const promotions = (page.Items ?? []).flatMap((item) => (typeof item.code === "string" ? [{ ...strip<PromotionItem>(item), promotionCodeId: String(item.SK).slice("PROMOTION#".length) } as PromotionItem] : []));
      return { credits, promotions };
    },
    async creditUse(userId, invoiceId) {
      return get<CreditUse>(creditUseKey(userId, invoiceId));
    },
    async useCredit(userId, use) {
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: { TableName: tableName, Item: { ...creditUseKey(userId, use.invoiceId), ...use }, ConditionExpression: "attribute_not_exists(PK)" } },
              { Update: { TableName: tableName, Key: creditsKey(userId), UpdateExpression: "SET balanceCents = balanceCents - :cents", ConditionExpression: "balanceCents >= :cents", ExpressionAttributeValues: { ":cents": use.cents } } },
            ],
          }),
        ),
      );
    },
    async creditApplied(userId, invoiceId, balanceTransactionId) {
      await client.send(new UpdateCommand({ TableName: tableName, Key: creditUseKey(userId, invoiceId), UpdateExpression: "SET balanceTransactionId = :id", ConditionExpression: "attribute_exists(PK)", ExpressionAttributeValues: { ":id": balanceTransactionId } }));
    },
    async promotionRedemptions(promotionCodeIds) {
      const counts = await Promise.all(promotionCodeIds.map(async (id) => [id, Number((await get<{ runRedemptions?: number }>(promotionCountKey(id)))?.runRedemptions ?? 0)] as const));
      return new Map(counts);
    },
    async redeemPromotion(userId, promotion, room) {
      const { promotionCodeId, ...item } = promotion;
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: { TableName: tableName, Item: { ...promotionKey(userId, promotionCodeId), ...item }, ConditionExpression: "attribute_not_exists(PK)" } },
              {
                Update: {
                  TableName: tableName,
                  Key: promotionCountKey(promotionCodeId),
                  UpdateExpression: "SET code = :code ADD runRedemptions :one",
                  // The code's most is this transaction's own condition: two accounts redeeming the last one at once can't both pass it.
                  ...(room === null ? {} : { ConditionExpression: "attribute_not_exists(runRedemptions) OR runRedemptions < :room" }),
                  ExpressionAttributeValues: { ":code": promotion.code, ":one": 1, ...(room === null ? {} : { ":room": room }) },
                },
              },
            ],
          }),
        );
        return "redeemed";
      } catch (err) {
        const why = reasons(err);
        if (!why) throw err;
        if (why[0]?.Code === "ConditionalCheckFailed") return "redeemed_before";
        if (why[1]?.Code === "ConditionalCheckFailed") return "used_up";
        if (why.some((reason) => reason.Code === "TransactionConflict")) return "conflict";
        throw err;
      }
    },
  };
}

let fromEnvironment: Rewards | undefined;

/** The rewards in the table the infrastructure names (TABLE_NAME), made at the first request. */
export function rewardsFromEnvironment(env: NodeJS.ProcessEnv = process.env): Rewards {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to each function that reads the table");
  fromEnvironment = tableRewards(env.TABLE_NAME);
  return fromEnvironment;
}
