import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { INSTALLATION_ID } from "./caller.ts";

/**
 * The problems customers report from the app (docs/aws-architecture.md, "Problem reports, as
 * built"): from any screen, signed in or not, the app sends its version, platform and environment,
 * the user's note and the tails of its own logs, each scrubbed on the computer first
 * (src/main/report.ts): never a profile value, password, code, email's contents, token or key. The
 * report itself is kept in S3, a table item an index of it for the owner's Reports panel, both for
 * REPORT_DAYS. A few a day an account and an installation; signed out, a few a day an installation
 * and a network, and only so many a day from everyone signed out.
 */

/** The longest note a report may hold. */
export const NOTE_LENGTH = 2000;
/** The most a report's body may be, in bytes: the logs' tails, which the app cuts to fit. */
export const REPORT_BYTES = 256 * 1024;
/** The most logs a report may carry. */
export const LOG_COUNT = 8;

/** How long a report is kept: its index item goes by itself (expiresAt), its object by the bucket's lifecycle rule. */
export const REPORT_DAYS = 90;
const DAY_MS = 86_400_000;

/** What may be reported in a UTC day, by whom (each a counter of the day, LIMIT_KEYS). */
export const REPORT_LIMITS = {
  /** An account, signed in. */
  account: 5,
  /** An installation, signed in or not. */
  installation: 5,
  /** A network (caller.ts' networkOf), signed out. */
  network: 10,
  /** Everyone signed out together: what the open route's spam can cost at most. */
  "signed-out": 100,
} as const;
export type LimitKind = keyof typeof REPORT_LIMITS;

/** The partition every report's index item is in: one, for the owner's list, newest first. */
export const REPORTS = "REPORTS";
export const reportKey = (at: string, reportId: string) => ({ PK: REPORTS, SK: `REPORT#${at}#${reportId}` });
/** A day's counter of what `kind` `id` reported: `count`, gone a day after its day (expiresAt). */
export const limitKey = (kind: LimitKind, id: string, day: string) => ({ PK: `REPORTLIMIT#${kind}#${id}`, SK: `DAY#${day}` });
/** Where a report's whole is kept in the bucket. */
export const objectKey = (reportId: string) => `reports/${reportId}.json`;

/** The platforms the app runs on, as Node names them. */
const PLATFORMS = ["darwin", "win32", "linux"] as const;
const ENVIRONMENTS = ["dev", "staging", "prod"] as const;
const BUILDS = ["internal", "customer"] as const;

/** The app as a report describes it: what it is and what it runs on. */
export interface ReportedApp {
  version: string;
  environment: (typeof ENVIRONMENTS)[number] | null;
  build: (typeof BUILDS)[number] | null;
  platform: (typeof PLATFORMS)[number];
  arch: string | null;
  /** The operating system's name and version, as the app says it ("macOS 15.6", "Windows 10.0.26100"). */
  os: string | null;
}

/** One of the app's logs, its tail as the app scrubbed it. */
export interface ReportedLog {
  /** Its file's name: "errors.log", "install.log". */
  name: string;
  text: string;
  /** Whether it was cut to its last part. */
  truncated: boolean;
}

/** What a report says, as the app sent it. */
export interface ReportAsked {
  note: string | null;
  app: ReportedApp;
  logs: ReportedLog[];
  /** The app's installation id, in the body: the signed-out route has no X-Installation-Id. */
  installationId: string | null;
}

/** A report as it is kept in the bucket: what it says, with who sent it and when. */
export interface StoredReport extends ReportAsked {
  reportId: string;
  at: string;
  /** The environment the backend is (APP_ENV). */
  received: string | null;
  /** The account that sent it; null for a report sent signed out. */
  userId: string | null;
}

/** A REPORT#<at>#<reportId> item: what the owner's list shows of a report. */
export interface ReportItem {
  reportId: string;
  at: string;
  userId: string | null;
  installationId: string | null;
  version: string;
  environment: string | null;
  platform: string;
  os: string | null;
  note: string | null;
  /** The report's size, in bytes, and its logs' names. */
  bytes: number;
  logs: string[];
}

/** A version as the app's package.json has it: numbers, and a prerelease's tail. */
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.-]{1,32})?$/;
/** A log's file name: letters, digits, dots, dashes and underscores, ending .log. */
const LOG_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}\.log$/;
/** A short plain value (an arch, an OS's name and version): printable, without control characters. */
const PLAIN = /^[\x20-\x7e]{1,80}$/;

/** Control characters but newlines and tabs, which a log keeps. */
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

/**
 * The report a body asks for, or null for one that isn't: an optional note (up to NOTE_LENGTH), the
 * app (its version, platform, and optionally its environment, build, arch and OS), up to LOG_COUNT
 * logs (each a file's name and its text) and optionally the installation's id. The body's own size
 * is the route's to check (REPORT_BYTES).
 */
export function reportOf(body: Record<string, unknown> | undefined): ReportAsked | null {
  const { note, app, logs, installationId } = body ?? {};
  if (note !== undefined && note !== null && typeof note !== "string") return null;
  const remark = typeof note === "string" ? note.replace(CONTROL, "").trim() : "";
  if (remark.length > NOTE_LENGTH) return null;
  if (!app || typeof app !== "object" || Array.isArray(app)) return null;
  const { version, environment, build, platform, arch, os } = app as Record<string, unknown>;
  const optional = <T extends string>(value: unknown, allowed: readonly T[]): T | null | undefined => (value === undefined || value === null ? null : allowed.includes(value as T) ? (value as T) : undefined);
  const plain = (value: unknown): string | null | undefined => (value === undefined || value === null ? null : typeof value === "string" && PLAIN.test(value) ? value : undefined);
  if (typeof version !== "string" || !VERSION.test(version) || !PLATFORMS.includes(platform as (typeof PLATFORMS)[number])) return null;
  const described = { environment: optional(environment, ENVIRONMENTS), build: optional(build, BUILDS), arch: plain(arch), os: plain(os) };
  if (Object.values(described).includes(undefined)) return null;
  if (logs !== undefined && !Array.isArray(logs)) return null;
  const listed: ReportedLog[] = [];
  for (const log of (logs as unknown[] | undefined) ?? []) {
    if (!log || typeof log !== "object") return null;
    const { name, text, truncated } = log as Record<string, unknown>;
    if (typeof name !== "string" || !LOG_NAME.test(name) || typeof text !== "string" || (truncated !== undefined && typeof truncated !== "boolean")) return null;
    if (listed.some((other) => other.name === name)) return null;
    listed.push({ name, text: text.replace(CONTROL, ""), truncated: truncated === true });
  }
  if (listed.length > LOG_COUNT) return null;
  const installation = typeof installationId === "string" ? installationId.toLowerCase() : null;
  if (installationId !== undefined && installationId !== null && !(installation && INSTALLATION_ID.test(installation))) return null;
  return {
    note: remark || null,
    app: { version, platform: platform as ReportedApp["platform"], ...(described as Omit<ReportedApp, "version" | "platform">) },
    logs: listed,
    installationId: installation,
  };
}

/** The UTC day of `at` (YYYY-MM-DD): what the limits count by. */
export const dayOf = (at: Date) => at.toISOString().slice(0, 10);

/** When the next UTC day starts after `at`: when a limit reached today lets the next report in. */
export function nextDayAt(at: Date): string {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + 1)).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Who a report counts against: the day's counters it must stay under. */
export type Limit = { kind: LimitKind; id: string };

/** A report as the owner's list shows it, the account's email from the user pool. */
export interface ReportView {
  reportId: string;
  at: string;
  userId: string | null;
  email: string | null;
  installationId: string | null;
  version: string;
  environment: string | null;
  platform: string;
  os: string | null;
  note: string | null;
  bytes: number;
  logs: string[];
}

/** The owner's list (docs/api-contract.md, GET /admin/reports): the items as read, newest first, each with its account's email. */
export function reportsView(items: ReportItem[], emails: ReadonlyMap<string, string | null>): ReportView[] {
  return [...items]
    .sort((a, b) => b.at.localeCompare(a.at) || b.reportId.localeCompare(a.reportId))
    .map((item) => ({
      reportId: item.reportId,
      at: item.at,
      userId: item.userId ?? null,
      email: item.userId ? (emails.get(item.userId) ?? null) : null,
      installationId: item.installationId ?? null,
      version: item.version,
      environment: item.environment ?? null,
      platform: item.platform,
      os: item.os ?? null,
      note: item.note ?? null,
      bytes: Number(item.bytes) || 0,
      logs: Array.isArray(item.logs) ? item.logs.filter((name): name is string => typeof name === "string") : [],
    }));
}

/** A report id as the owner's route takes one in its path: a random UUID, as the backend makes them. */
export const REPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The reports in the table and the bucket: what the routes read and write of them. */
export interface Reports {
  /**
   * Counts the report against each of `limits` for its day and puts its index item, all or none:
   * the limit that was already reached where one was (the first of `limits` that was).
   */
  record(item: ReportItem, limits: Limit[], at: Date): Promise<"written" | { limit: LimitKind }>;
  /** Keeps the report's whole in the bucket. */
  store(report: StoredReport, body: string): Promise<void>;
  /** Takes back an index item whose report couldn't be stored, so the list never shows one that isn't there. */
  unrecord(item: Pick<ReportItem, "at" | "reportId">): Promise<void>;
  /** The newest `limit` index items, newest first. */
  list(limit: number): Promise<ReportItem[]>;
  /** A report's whole, as stored; null where there is none. */
  read(reportId: string): Promise<StoredReport | null>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface TableSender {
  send(command: QueryCommand | TransactWriteCommand | DeleteCommand): Promise<unknown>;
}

/** What the bucket is sent through: S3's client, or a test's stand-in. */
export interface BucketSender {
  send(command: PutObjectCommand | GetObjectCommand): Promise<unknown>;
}

/**
 * The reports in DynamoDB table `tableName` and S3 bucket `bucket`; null for a function given none
 * (the owner's list reads the table alone), which may then neither store nor read a report whole.
 */
export function storedReports(
  tableName: string,
  bucket: string | null,
  table: TableSender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } }),
  s3: BucketSender = new S3Client({}),
): Reports {
  const theBucket = (): string => {
    if (!bucket) throw new Error("REPORTS_BUCKET isn't set: the infrastructure gives it to the routes that store or read a report whole");
    return bucket;
  };
  return {
    async record(item, limits, at) {
      const day = dayOf(at);
      // A day's counter goes a day after its day ends.
      const gone = Math.floor((Date.parse(nextDayAt(at)) + DAY_MS) / 1000);
      const expiresAt = Math.floor((Date.parse(item.at) + REPORT_DAYS * DAY_MS) / 1000);
      try {
        await table.send(
          new TransactWriteCommand({
            TransactItems: [
              ...limits.map(({ kind, id }) => ({
                Update: {
                  TableName: tableName,
                  Key: limitKey(kind, id, day),
                  UpdateExpression: "SET expiresAt = :gone ADD #count :one",
                  ConditionExpression: "attribute_not_exists(#count) OR #count < :most",
                  ExpressionAttributeNames: { "#count": "count" },
                  ExpressionAttributeValues: { ":gone": gone, ":one": 1, ":most": REPORT_LIMITS[kind] },
                },
              })),
              { Put: { TableName: tableName, Item: { ...reportKey(item.at, item.reportId), ...item, expiresAt }, ConditionExpression: "attribute_not_exists(PK)" } },
            ],
          }),
        );
        return "written";
      } catch (err) {
        if (!(err instanceof TransactionCanceledException)) throw err;
        const reasons = err.CancellationReasons ?? [];
        const reached = limits.findIndex((_, index) => reasons[index]?.Code === "ConditionalCheckFailed");
        if (reached !== -1) return { limit: limits[reached]!.kind };
        throw err;
      }
    },
    async store(report, body) {
      await s3.send(new PutObjectCommand({ Bucket: theBucket(), Key: objectKey(report.reportId), Body: body, ContentType: "application/json; charset=utf-8" }));
    },
    async unrecord({ at, reportId }) {
      await table.send(new DeleteCommand({ TableName: tableName, Key: reportKey(at, reportId) }));
    },
    async list(limit) {
      const items: ReportItem[] = [];
      let start: Record<string, unknown> | undefined;
      do {
        const page = (await table.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: "PK = :pk AND begins_with(SK, :report)",
            ExpressionAttributeValues: { ":pk": REPORTS, ":report": "REPORT#" },
            ScanIndexForward: false,
            Limit: limit - items.length,
            ...(start ? { ExclusiveStartKey: start } : {}),
          }),
        )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
        for (const { PK: _pk, SK: _sk, expiresAt: _gone, ...item } of page.Items ?? []) items.push(item as unknown as ReportItem);
        start = page.LastEvaluatedKey;
      } while (start && items.length < limit);
      return items;
    },
    async read(reportId) {
      try {
        const object = (await s3.send(new GetObjectCommand({ Bucket: theBucket(), Key: objectKey(reportId) }))) as { Body?: { transformToString(encoding: string): Promise<string> } };
        const text = await object.Body?.transformToString("utf8");
        return text ? (JSON.parse(text) as StoredReport) : null;
      } catch (err) {
        if ((err as { name?: string }).name === "NoSuchKey") return null;
        throw err;
      }
    },
  };
}

/**
 * The reports in the table and bucket the infrastructure names (TABLE_NAME, REPORTS_BUCKET), made at
 * the first call. The owner's list has no bucket: it reads the index alone.
 */
let fromEnvironment: Reports | undefined;
export function reportsFromEnvironment(env: NodeJS.ProcessEnv = process.env): Reports {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to every function that reads the table");
  fromEnvironment = storedReports(env.TABLE_NAME, env.REPORTS_BUCKET || null);
  return fromEnvironment;
}
