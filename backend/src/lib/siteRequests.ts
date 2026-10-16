import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { accountKey } from "./accounts.ts";

/**
 * The sites customers ask for (docs/aws-architecture.md, "Site requests, as built"): any account
 * that may use the app suggests one from it (POST /site-requests), a few a day; the owner sees them
 * grouped by the site's domain, with how many accounts asked for each, and marks each domain new,
 * planned, added or declined (the /admin/site-requests routes). A request holds the site's name and
 * address, an optional note and when it was asked, with the account that asked: nothing of a
 * profile, which never reaches the backend.
 */

/** Where a domain stands, as the owner sets it: new until they decide. */
export const SITE_REQUEST_STATUSES = ["new", "planned", "added", "declined"] as const;
export type SiteRequestStatus = (typeof SITE_REQUEST_STATUSES)[number];

/** The longest site name, address and note a request may hold. */
export const NAME_LENGTH = 80;
export const URL_LENGTH = 300;
export const NOTE_LENGTH = 300;

/** How many site requests an account may make in a day (24 hours on from each). */
export const SITE_REQUESTS_PER_DAY = 5;
const DAY_MS = 86_400_000;

/** The partition every site request and domain is in: one for the owner's list, which is small. */
export const SITE_REQUESTS = "SITEREQUESTS";
export const domainKey = (domain: string) => ({ PK: SITE_REQUESTS, SK: `DOMAIN#${domain}` });
/** One account's request of a domain: asking again changes it, so a domain counts each account once. */
export const requestKey = (domain: string, userId: string) => ({ PK: SITE_REQUESTS, SK: `REQUEST#${domain}#${userId}` });

/** What an account asks for: the site's name and address as typed, its domain, and its note. */
export interface SiteRequestAsked {
  name: string;
  /** The address, as the app sent it: http or https, with a host that has a domain. */
  url: string;
  /** The address's host in lower case, without "www.": what requests are counted by. */
  domain: string;
  note: string | null;
}

/** A REQUEST#<domain>#<userId> item: an account's request of a domain, as last asked. */
export interface SiteRequestItem extends SiteRequestAsked {
  userId: string;
  /** When it was last asked, and first. */
  at: string;
  firstAt: string;
}

/** A DOMAIN#<domain> item: how many accounts asked for the domain, and what the owner decided. */
export interface DomainItem {
  domain: string;
  /** The name the first request gave it. */
  name: string;
  status: SiteRequestStatus;
  /** How many accounts asked for it. */
  count: number;
  firstAt: string;
  lastAt: string;
  /** When the owner last set its status, and their user id. */
  statusChangedAt?: string;
  statusBy?: string;
}

/** The site requests in the table: what the routes read and write of them. */
export interface SiteRequests {
  /** The account's request of `domain`, read consistently, or null where it never asked for it. */
  request(domain: string, userId: string): Promise<SiteRequestItem | null>;
  /**
   * Records the account's request (access pattern 16): its REQUEST# item put (made, or `seen`
   * changed as it was read), its domain's count raised where it is the account's first, and the
   * account's `recentSiteRequests` set as given, on condition its `version` is still the one read;
   * all or none. "conflict" where something changed since it was read.
   */
  suggest(userId: string, suggestion: { asked: SiteRequestAsked; at: string; seen: SiteRequestItem | null; version: number; recent: string[] }): Promise<"written" | "conflict">;
  /** Every domain asked for and every request, read consistently. */
  list(): Promise<{ domains: DomainItem[]; requests: SiteRequestItem[] }>;
  /** Sets the domain's status (the owner's): null where no account asked for it. */
  setStatus(domain: string, change: { status: SiteRequestStatus; at: string; by: string }): Promise<DomainItem | null>;
}

/** Text as a request takes it: control characters and runs of spaces made one space, trimmed. */
function clean(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, " ").trim();
}

/** The domain of a site's address: its host in lower case (punycode, as URL makes it), without "www."; null for one that isn't a site's (no dot, an IP address, a port's host alone). */
export function domainOf(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(host) || host.length > 253) return null;
  return host.replace(/^www\./, "");
}

/**
 * The request a body asks for, or null for one that isn't: a site's name (1 to NAME_LENGTH
 * characters) and its address (http or https, up to URL_LENGTH, with a site's host; one typed
 * without "https://" is taken as https), and an optional note (up to NOTE_LENGTH).
 */
export function siteRequestOf(body: Record<string, unknown> | undefined): SiteRequestAsked | null {
  const { name, url, note } = body ?? {};
  if (typeof name !== "string" || typeof url !== "string" || (note !== undefined && note !== null && typeof note !== "string")) return null;
  const title = clean(name);
  const typed = clean(url);
  const remark = typeof note === "string" ? clean(note) : "";
  if (!title || title.length > NAME_LENGTH || !typed || typed.length > URL_LENGTH || remark.length > NOTE_LENGTH || /\s/.test(typed)) return null;
  let address: URL;
  try {
    address = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`);
  } catch {
    return null;
  }
  if ((address.protocol !== "https:" && address.protocol !== "http:") || address.username || address.password) return null;
  const domain = domainOf(address);
  if (!domain) return null;
  return { name: title, url: address.href.length <= URL_LENGTH ? address.href : typed, domain, note: remark || null };
}

/** The account's requests of the last day as of `at`, from its ACCOUNT item's `recentSiteRequests`. */
export function recentRequests(recent: unknown, at: Date): string[] {
  const since = at.getTime() - DAY_MS;
  return (Array.isArray(recent) ? recent : []).filter((time): time is string => typeof time === "string" && Date.parse(time) > since && Date.parse(time) <= at.getTime()).sort();
}

/** When the account may ask again, where its day's requests are all made: a day after the oldest. Null while it may. */
export function nextRequestAt(recent: readonly string[]): string | null {
  if (recent.length < SITE_REQUESTS_PER_DAY) return null;
  return new Date(Date.parse(recent[recent.length - SITE_REQUESTS_PER_DAY]!) + DAY_MS).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** A domain as the owner's routes take one in their path: a site's domain, as domainOf makes them. */
export function domainParameter(value: string | undefined): string | null {
  if (!value) return null;
  const domain = decodeURIComponent(value).toLowerCase();
  return /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(domain) && domain.length <= 253 ? domain : null;
}

/** A status as the owner's route takes one; null otherwise. */
export function statusOf(value: unknown): SiteRequestStatus | null {
  return (SITE_REQUEST_STATUSES as readonly unknown[]).includes(value) ? (value as SiteRequestStatus) : null;
}

/** A request as the owner's list shows it, the account's email from the user pool. */
export interface SiteRequestView {
  userId: string;
  email: string | null;
  name: string;
  url: string;
  note: string | null;
  at: string;
}

/** A domain as the owner's list shows it (docs/api-contract.md, GET /admin/site-requests). */
export interface DomainView {
  domain: string;
  name: string;
  status: SiteRequestStatus;
  count: number;
  firstAt: string;
  lastAt: string;
  statusChangedAt: string | null;
  /** Its requests, newest first. */
  requests: SiteRequestView[];
}

/** The owner's list: each domain with its requests, those asked by the most accounts first, then the most recent. */
export function domainsView(listed: { domains: DomainItem[]; requests: SiteRequestItem[] }, emails: ReadonlyMap<string, string | null>): DomainView[] {
  const byDomain = new Map<string, SiteRequestItem[]>();
  for (const request of listed.requests) byDomain.set(request.domain, [...(byDomain.get(request.domain) ?? []), request]);
  return listed.domains
    .map((domain) => {
      const requests = (byDomain.get(domain.domain) ?? []).sort((a, b) => b.at.localeCompare(a.at));
      return {
        domain: domain.domain,
        name: domain.name,
        status: statusOf(domain.status) ?? "new",
        // The requests held, where a count and they differ: those are what was asked.
        count: requests.length || domain.count,
        firstAt: domain.firstAt,
        lastAt: domain.lastAt,
        statusChangedAt: domain.statusChangedAt ?? null,
        requests: requests.map((request) => ({ userId: request.userId, email: emails.get(request.userId) ?? null, name: request.name, url: request.url, note: request.note ?? null, at: request.at })),
      };
    })
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt) || a.domain.localeCompare(b.domain));
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: GetCommand | QueryCommand | TransactWriteCommand | UpdateCommand): Promise<unknown>;
}

/** The site requests in DynamoDB table `tableName`. */
export function tableSiteRequests(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): SiteRequests {
  return {
    async request(domain, userId) {
      const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: requestKey(domain, userId), ConsistentRead: true }))) as { Item?: SiteRequestItem };
      return Item ?? null;
    },
    async suggest(userId, { asked, at, seen, version, recent }) {
      const pinned = version === 0 ? { condition: "attribute_not_exists(#version)", values: {} } : { condition: "#version = :version", values: { ":version": version } };
      const item: SiteRequestItem = { ...asked, userId, at, firstAt: seen?.firstAt ?? at };
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  UpdateExpression: "SET recentSiteRequests = :recent, #version = :next",
                  // The day's requests were counted from `recentSiteRequests` as of this version: none since.
                  ConditionExpression: `attribute_exists(PK) AND ${pinned.condition}`,
                  ExpressionAttributeNames: { "#version": "version" },
                  ExpressionAttributeValues: { ...pinned.values, ":recent": recent, ":next": version + 1 },
                },
              },
              {
                Put: {
                  TableName: tableName,
                  Item: { ...requestKey(asked.domain, userId), ...item },
                  ...(seen ? { ConditionExpression: "#at = :seen", ExpressionAttributeNames: { "#at": "at" }, ExpressionAttributeValues: { ":seen": seen.at } } : { ConditionExpression: "attribute_not_exists(PK)" }),
                },
              },
              {
                Update: {
                  TableName: tableName,
                  Key: domainKey(asked.domain),
                  UpdateExpression: `SET #domain = :domain, #name = if_not_exists(#name, :name), #status = if_not_exists(#status, :new), firstAt = if_not_exists(firstAt, :at), lastAt = :at${seen ? "" : " ADD #count :one"}`,
                  ExpressionAttributeNames: { "#domain": "domain", "#name": "name", "#status": "status", ...(seen ? {} : { "#count": "count" }) },
                  ExpressionAttributeValues: { ":domain": asked.domain, ":name": asked.name, ":new": "new", ":at": at, ...(seen ? {} : { ":one": 1 }) },
                },
              },
            ],
          }),
        );
        return "written";
      } catch (err) {
        if (err instanceof TransactionCanceledException && err.CancellationReasons?.some((reason) => reason.Code === "ConditionalCheckFailed" || reason.Code === "TransactionConflict")) return "conflict";
        throw err;
      }
    },
    async list() {
      const domains: DomainItem[] = [];
      const requests: SiteRequestItem[] = [];
      let start: Record<string, unknown> | undefined;
      do {
        const page = (await client.send(
          new QueryCommand({ TableName: tableName, KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": SITE_REQUESTS }, ConsistentRead: true, ...(start ? { ExclusiveStartKey: start } : {}) }),
        )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
        for (const { PK: _pk, SK, ...item } of page.Items ?? []) {
          if (String(SK).startsWith("DOMAIN#")) domains.push(item as unknown as DomainItem);
          else if (String(SK).startsWith("REQUEST#")) requests.push(item as unknown as SiteRequestItem);
        }
        start = page.LastEvaluatedKey;
      } while (start);
      return { domains, requests };
    },
    async setStatus(domain, { status, at, by }) {
      try {
        const { Attributes } = (await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: domainKey(domain),
            UpdateExpression: "SET #status = :status, statusChangedAt = :at, statusBy = :by",
            ConditionExpression: "attribute_exists(PK)",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: { ":status": status, ":at": at, ":by": by },
            ReturnValues: "ALL_NEW",
          }),
        )) as { Attributes?: Record<string, unknown> };
        const { PK: _pk, SK: _sk, ...item } = Attributes ?? {};
        return item as unknown as DomainItem;
      } catch (err) {
        if ((err as { name?: string }).name === "ConditionalCheckFailedException") return null;
        throw err;
      }
    },
  };
}

/** The site requests in the table the infrastructure names (TABLE_NAME), made at the first call. */
let fromEnvironment: SiteRequests | undefined;
export function siteRequestsFromEnvironment(env: NodeJS.ProcessEnv = process.env): SiteRequests {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to every function that reads the table");
  fromEnvironment = tableSiteRequests(env.TABLE_NAME);
  return fromEnvironment;
}
