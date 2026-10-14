/**
 * The backend's log lines: one JSON object each, which Lambda's JSON log format wraps with its
 * time, level and request id. Only the plain values a line names: never a request's body or
 * headers, and a field whose name says it holds a credential is written as "[redacted]".
 */

/** What a line may carry: plain values, so a whole request or token can't be passed by mistake. */
export type Fields = Record<string, string | number | boolean | null | undefined>;

/** Field names whose values are never written. */
const SECRET = /authorization|token|secret|password|cookie|body|ssn|license/i;

/** `fields` with every value whose name says it holds a credential replaced. */
export function redacted(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, SECRET.test(name) ? "[redacted]" : value]));
}

/** Where lines go: the console, which Lambda sends to the function's log group. */
export type Sink = Pick<Console, "info" | "warn" | "error">;

export function logger(sink: Sink = console) {
  const line = (level: keyof Sink) => (event: string, fields: Fields = {}) => sink[level]({ event, ...redacted(fields) });
  return { info: line("info"), warn: line("warn"), error: line("error") };
}

export type Log = ReturnType<typeof logger>;

export const log = logger();
