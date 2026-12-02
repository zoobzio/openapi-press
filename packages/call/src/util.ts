/**
 * The predicates and arithmetic the wrappers are built from, exported so
 * consumers can reuse them in their own wrappers and policies.
 */

import {
  NetworkError,
  RateLimitError,
  ServerError,
  TimeoutError,
} from "@openapi-press/error";

import type {
  AnyWrapper,
  CacheEntry,
  CacheStore,
  CallKey,
  CallMeta,
  CircuitState,
  RetryPolicy,
} from "./types";

/**
 * Whether an error is worth retrying on its face: the server failed, asked
 * for backpressure, was never reached, or did not answer within the budget
 * `withTimeout` gave it. Everything else — including aborts, which are the
 * caller's own intent — is final.
 *
 * A timeout only reaches a retry that sits outside it, where the budget is
 * each attempt's; a timeout outside the retry bounds the whole sequence and
 * is never seen by it.
 */
export const isTransient = (error: unknown): boolean =>
  error instanceof ServerError ||
  error instanceof RateLimitError ||
  error instanceof NetworkError ||
  error instanceof TimeoutError;

/** Exponential backoff delay in ms for the Nth retry (1-based). */
export const backoff = (policy: RetryPolicy, retry: number): number =>
  policy.backoffMs * 2 ** (retry - 1);

/**
 * The default {@link CallKey}: endpoint plus JSON-serialized args. Args that
 * do not serialize meaningfully (signals, functions) collapse — pass a custom
 * key to wrappers that group calls when that matters.
 */
export const callKey: CallKey = (meta, args) =>
  `${meta.method} ${meta.path} ${JSON.stringify(args)}`;

/**
 * The invocation's args with `signal` in its trailing options, for wrappers
 * that cancel what they wrap. A call takes one positional arg per `{param}`
 * of its path and then an options object, so that is where the signal goes:
 * options already there are kept, and created when the caller passed none.
 * Replaces any signal the options carry — forward that one into yours first
 * if both should cancel the call.
 */
export const withSignal = <A extends unknown[]>(
  meta: CallMeta,
  args: A,
  signal: AbortSignal,
): A => {
  const index = meta.path.match(/\{[^}]+\}/g)?.length ?? 0;
  const next: unknown[] = [...args];
  const options: unknown = next[index];
  next[index] = {
    ...(typeof options === "object" && options !== null ? options : {}),
    signal,
  };
  return next as A;
};

/** The abort signal an invocation's trailing options carry, if any. */
export const signalOf = (
  meta: CallMeta,
  args: unknown[],
): AbortSignal | undefined => {
  const index = meta.path.match(/\{[^}]+\}/g)?.length ?? 0;
  const options = args[index] as { signal?: unknown } | null | undefined;
  return options?.signal instanceof AbortSignal ? options.signal : undefined;
};

/**
 * The keys `wrappers` require that `ctx` does not supply, deduplicated. Only
 * `undefined` counts as missing — an explicit `false` is the caller choosing
 * to run without the piece, and it is the wrapper's job to honor that.
 */
export const missingRequirements = (
  wrappers: readonly AnyWrapper[],
  ctx: object,
): string[] => {
  const supplied = ctx as Record<string, unknown>;
  const missing = new Set<string>();
  for (const wrapper of wrappers) {
    for (const key of wrapper.requires ?? []) {
      if (supplied[key] === undefined) missing.add(key);
    }
  }
  return [...missing];
};

/**
 * A closed circuit, for `withCircuitBreaker` to keep its count in. Whoever
 * holds the state decides who shares the breaker: hand the same one to
 * several clients as `circuit` and they trip together; hand a client a fresh
 * one and it stands apart from every other.
 */
export const circuitState = (): CircuitState => ({
  failures: 0,
  openedAt: 0,
  probing: false,
});

/**
 * An in-process {@link CacheStore}. State lives as long as the store does, and
 * is shared by every client handed the same one — so scope it to whoever may
 * see the same responses: one per app in a browser, one per request on a
 * server acting for many users.
 */
export const memoryCache = (): CacheStore => {
  const entries = new Map<string, { entry: CacheEntry; expires: number }>();
  return {
    get: (key) => {
      const hit = entries.get(key);
      if (hit === undefined) return undefined;
      if (hit.expires > Date.now()) return hit.entry;
      entries.delete(key);
      return undefined;
    },
    set: (key, entry, ttlMs) => {
      entries.set(key, { entry, expires: Date.now() + ttlMs });
    },
  };
};
