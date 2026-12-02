/**
 * The instrumentation contract: a call is an async function carrying its meta
 * and a `.with` combinator; a wrapper is a signature-preserving transform of
 * its handler. Everything the package ships — and everything consumers write
 * themselves — speaks these three types.
 */

import type { UnauthorizedError } from "@openapi-press/error";

/** What a call is about: the endpoint it targets. Wrappers read this for eligibility. */
export interface CallMeta {
  /** HTTP method, as the descriptor declared it. */
  method: string;
  /** OpenAPI schema path with `{param}` placeholders. */
  path: string;
}

/** A bare async function — the thing wrappers transform. */
export type Handler<A extends unknown[], R> = (...args: A) => Promise<R>;

/**
 * A signature-preserving transform of a handler. Generic over the handler's
 * shape, so one wrapper instruments any call regardless of its arguments or
 * result.
 *
 * `Req` is what the wrapper needs from whoever builds the client: the keys it
 * reads off `ctx`, the config the call was bound with. A wrapper that needs
 * nothing is a plain function. One that needs something also lists the keys
 * in `requires`, which is what lets a missing piece fail when the client is
 * built rather than when the endpoint is first called — see
 * {@link defineWrapper}.
 */
export type Wrapper<Req extends object = object> = {
  <A extends unknown[], R>(
    next: Handler<A, R>,
    meta: CallMeta,
    ctx: Req,
  ): Handler<A, R>;
  /** The `ctx` keys this wrapper cannot run without. */
  readonly requires?: readonly (keyof Req & string)[];
};

/**
 * Any wrapper, whatever it requires. Wrappers are contravariant in `Req` — one
 * that needs less runs anywhere one that needs more does — so `never` is the
 * top of the family.
 */
export type AnyWrapper = Wrapper<never>;

/** What a single wrapper requires of the config. */
export type RequirementOf<W> = W extends Wrapper<infer Req> ? Req : object;

/** What a list of wrappers requires between them: every requirement at once. */
export type Requirements<W extends readonly unknown[]> = W extends readonly [
  infer Head,
  ...infer Tail,
]
  ? RequirementOf<Head> & Requirements<Tail>
  : object;

/**
 * An instrumented callable. `.with(...wrappers)` returns a new call with the
 * wrappers applied — the original is untouched, so wrapped variants can be
 * derived freely. Listed wrappers apply outside-in (`with(a, b)` runs `a`
 * around `b`), and a later `.with` wraps outside an earlier one.
 *
 * `.with` takes wrappers that require nothing: a bound call does not expose
 * the config it was built with to the type system. Hand a wrapper its
 * dependency inline (`withReauth(refresh)`) to apply it here.
 */
export interface Call<A extends unknown[], R> {
  (...args: A): Promise<R>;
  readonly meta: CallMeta;
  with(...wrappers: Wrapper[]): Call<A, R>;
}

/** Retry behavior. Overridden per field via `withRetry({ ... })`. */
export interface RetryPolicy {
  /** Maximum retries after the initial attempt. */
  attempts: number;
  /** Base backoff in ms; retry N waits `backoffMs * 2^(N-1)`. */
  backoffMs: number;
  /** HTTP methods eligible for retry (compared case-insensitively). */
  methods: string[];
  /** Whether a thrown error is worth retrying. */
  on: (error: unknown, meta: CallMeta) => boolean;
}

/**
 * Derives the identity of an invocation, for wrappers that group calls
 * (dedupe, cache). Two invocations with the same key are the same call.
 */
export type CallKey = (meta: CallMeta, args: unknown[]) => string;

/** Circuit-breaker behavior. Overridden per field via `withCircuitBreaker({ ... })`. */
export interface CircuitBreakerPolicy {
  /** Consecutive counted failures that open the circuit. */
  failures: number;
  /** How long an open circuit refuses calls before allowing a probe. */
  cooldownMs: number;
  /** Whether a thrown error counts toward opening the circuit. */
  on: (error: unknown, meta: CallMeta) => boolean;
}

/**
 * A circuit breaker's memory: what `withCircuitBreaker` counts and when it
 * opened. Make one with `circuitState()`. A breaker keeps one of its own
 * unless the client's config supplies one as `circuit`.
 */
export interface CircuitState {
  /** Consecutive counted failures so far. */
  failures: number;
  /** When the circuit opened, as epoch ms; `0` while it is closed. */
  openedAt: number;
  /** Whether the probe call of an open circuit is in flight. */
  probing: boolean;
}

/** A cached result. The envelope keeps a cached `undefined` distinct from a miss. */
export interface CacheEntry {
  value: unknown;
}

/**
 * Where `withCache` keeps results. The store owns expiry: `set` is handed the
 * window, and `get` must stop returning the entry once it has passed. Either
 * method may be async, so a remote store fits the same contract.
 */
export interface CacheStore {
  get(key: string): CacheEntry | undefined | Promise<CacheEntry | undefined>;
  set(key: string, entry: CacheEntry, ttlMs: number): void | Promise<void>;
}

/** How `withCache` is tuned beyond its window. */
export interface CacheOptions {
  /** The invocation key; defaults to method, path and serialized args. */
  key?: CallKey;
  /**
   * The store to cache in. Supplying it here makes the wrapper
   * self-contained; leaving it out makes the wrapper require `cache` from
   * the client's config.
   */
  store?: CacheStore;
}

/** Restores credentials after a 401 so the call can be replayed. */
export type Refresh = (
  error: UnauthorizedError,
  meta: CallMeta,
) => void | Promise<void>;

/**
 * What `withCache(ttl)` requires of the client's config: a store, or an
 * explicit `false` to run uncached.
 */
export interface CacheRequirement {
  cache: CacheStore | false;
}

/**
 * What `withReauth()` requires of the client's config: a refresh callback, or
 * an explicit `false` to let 401s through.
 */
export interface ReauthRequirement {
  refresh: Refresh | false;
}
