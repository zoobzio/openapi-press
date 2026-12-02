/**
 * The wrappers the package ships. Each is a `with*` factory returning a
 * {@link Wrapper}; the suggested pattern is to name the instance after the
 * behavior and apply it through `.with`:
 *
 *     const retry = withRetry();
 *     const breaker = withCircuitBreaker();
 *     const getUser = client.users.get.with(retry, breaker);
 *
 * Dedupe and the circuit breaker keep their state in the factory's closure:
 * one instance applied to several endpoints shares state across them; calling
 * the factory per endpoint isolates it. Cache and reauth read what they need
 * from the client's config unless handed it inline — see the requirement
 * types in `types`.
 */

import {
  CircuitOpenError,
  TimeoutError,
  UnauthorizedError,
} from "@openapi-press/error";

import { DEFAULT_CIRCUIT_BREAKER, DEFAULT_RETRY } from "./constant";
import { defineWrapper } from "./service";
import type {
  CacheOptions,
  CacheRequirement,
  CacheStore,
  CallKey,
  CallMeta,
  CircuitBreakerPolicy,
  CircuitState,
  Handler,
  ReauthRequirement,
  Refresh,
  RetryPolicy,
  Wrapper,
} from "./types";
import { backoff, callKey, circuitState, signalOf, withSignal } from "./util";

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Retries failed attempts under the policy: the method must be eligible and
 * the error must satisfy `on`. Waits exponentially between attempts.
 */
export const withRetry =
  (config: Partial<RetryPolicy> = {}): Wrapper =>
  (next, meta) => {
    const policy: RetryPolicy = { ...DEFAULT_RETRY, ...config };
    const eligible = policy.methods.includes(meta.method.toUpperCase());
    return async (...args) => {
      for (let attempt = 1; ; attempt++) {
        try {
          return await next(...args);
        } catch (error) {
          if (
            !eligible ||
            attempt > policy.attempts ||
            !policy.on(error, meta)
          ) {
            throw error;
          }
          await sleep(backoff(policy, attempt));
        }
      }
    };
  };

/**
 * Bounds the call to a time budget, rejecting with {@link TimeoutError} when
 * it runs out — and cancelling the work: the call is handed an abort signal
 * in its trailing options, aborted when the budget runs out, so a transport
 * that honors signals drops the request instead of leaving it running. A
 * signal the caller passed still cancels the call; it is forwarded into the
 * one handed down. Placed outside retry it bounds the whole retried
 * sequence; inside, each attempt.
 */
export const withTimeout =
  (ms: number): Wrapper =>
  (next, meta) =>
  (...args) =>
    new Promise((resolve, reject) => {
      const controller = new AbortController();
      const outer = signalOf(meta, args);
      const forward = (): void => {
        controller.abort(outer?.reason);
      };
      if (outer?.aborted) forward();
      else outer?.addEventListener("abort", forward, { once: true });

      const timer = setTimeout(() => {
        reject(
          new TimeoutError({
            message: `Call timed out after ${ms}ms`,
            method: meta.method,
            path: meta.path,
          }),
        );
        // After the rejection: what the cancelled work throws is ignored.
        controller.abort();
      }, ms);
      const settle = (): void => {
        clearTimeout(timer);
        outer?.removeEventListener("abort", forward);
      };
      next(...withSignal(meta, args, controller.signal)).then(
        (value) => {
          settle();
          resolve(value);
        },
        (error: unknown) => {
          settle();
          reject(error as Error);
        },
      );
    });

/**
 * Shares one in-flight promise among identical concurrent invocations. Once
 * the promise settles the entry is cleared, so results are never cached —
 * only concurrent duplicates are folded into one.
 *
 * In-flight promises are kept per client: calls bound with the same config
 * share them, calls from different clients never do. A wrapper declared once
 * by an SDK therefore cannot hand one client's response to another.
 */
export const withDedupe = (key: CallKey = callKey): Wrapper => {
  const clients = new WeakMap<object, Map<string, Promise<unknown>>>();
  return <A extends unknown[], R>(
    next: Handler<A, R>,
    meta: CallMeta,
    ctx: object,
  ): Handler<A, R> => {
    let inflight = clients.get(ctx);
    if (inflight === undefined) {
      inflight = new Map();
      clients.set(ctx, inflight);
    }
    const pending = inflight;
    return (...args) => {
      const k = key(meta, args);
      const existing = pending.get(k);
      if (existing !== undefined) return existing as Promise<R>;
      const promise = next(...args);
      pending.set(k, promise);
      const clear = (): void => {
        pending.delete(k);
      };
      promise.then(clear, clear);
      return promise;
    };
  };
};

/**
 * Memoizes successful results for a time window, keyed per invocation.
 * Failures are never cached; an expired entry is refetched on the next call.
 *
 * With `options.store` the wrapper is self-contained. Without it the wrapper
 * requires `cache` from the client's config, so whoever builds the client
 * decides where results live and who shares them; `cache: false` there runs
 * the call uncached.
 */
export function withCache(
  ttlMs: number,
  options: CacheOptions & { store: CacheStore },
): Wrapper;
export function withCache(
  ttlMs: number,
  options?: CacheOptions,
): Wrapper<CacheRequirement>;
export function withCache(
  ttlMs: number,
  options: CacheOptions = {},
): Wrapper<CacheRequirement> {
  const key = options.key ?? callKey;
  const inline = options.store;
  const wrapper = <A extends unknown[], R>(
    next: Handler<A, R>,
    meta: CallMeta,
    ctx: Partial<CacheRequirement>,
  ): Handler<A, R> => {
    const store = inline ?? ctx.cache;
    if (store === undefined || store === false) return next;
    return async (...args) => {
      const k = key(meta, args);
      const hit = await store.get(k);
      if (hit !== undefined) return hit.value as R;
      const value = await next(...args);
      await store.set(k, { value }, ttlMs);
      return value;
    };
  };
  return inline === undefined ? defineWrapper(["cache"], wrapper) : wrapper;
}

/**
 * Fails fast once the endpoint keeps failing: after `failures` consecutive
 * counted errors the circuit opens and calls reject with
 * {@link CircuitOpenError} without reaching the handler. After `cooldownMs`
 * one probe call is let through — success closes the circuit, failure
 * reopens it.
 *
 * The wrapper keeps the circuit's state itself, so one instance is one
 * breaker wherever it is applied, across endpoints and across clients. A
 * client built with `circuit` in its config uses that state instead: its
 * breakers count there, apart from every client not handed the same one.
 */
export const withCircuitBreaker = (
  config: Partial<CircuitBreakerPolicy> = {},
): Wrapper => {
  const policy: CircuitBreakerPolicy = {
    ...DEFAULT_CIRCUIT_BREAKER,
    ...config,
  };
  const own = circuitState();
  return <A extends unknown[], R>(
    next: Handler<A, R>,
    meta: CallMeta,
    ctx: { circuit?: CircuitState },
  ): Handler<A, R> => {
    const state = ctx.circuit ?? own;
    return async (...args) => {
      if (state.openedAt !== 0) {
        if (Date.now() - state.openedAt < policy.cooldownMs || state.probing) {
          throw new CircuitOpenError({
            message: `Circuit open for ${meta.method} ${meta.path}`,
            method: meta.method,
            path: meta.path,
          });
        }
        state.probing = true;
      }
      try {
        const value = await next(...args);
        state.failures = 0;
        state.openedAt = 0;
        state.probing = false;
        return value;
      } catch (error) {
        const wasProbe = state.probing;
        state.probing = false;
        if (policy.on(error, meta)) {
          state.failures++;
          if (wasProbe || state.failures >= policy.failures) {
            state.openedAt = Date.now();
          }
        }
        throw error;
      }
    };
  };
};

/**
 * Resolves with a computed default instead of throwing. The fallback must
 * produce the call's result type — the wrapper cannot verify that, so the
 * contract is the author's to keep.
 */
export const withFallback =
  (fallback: (error: unknown, meta: CallMeta) => unknown): Wrapper =>
  <A extends unknown[], R>(
    next: Handler<A, R>,
    meta: CallMeta,
  ): Handler<A, R> =>
  async (...args) => {
    try {
      return await next(...args);
    } catch (error) {
      return (await fallback(error, meta)) as R;
    }
  };

/**
 * Recovers from expired credentials: on {@link UnauthorizedError}, runs
 * `refresh` once and replays the call. The refresh must make the new
 * credentials visible to the transport (a fetch reading a token store,
 * cookies, …) — the replay sends whatever the transport now resolves. A
 * second UnauthorizedError propagates.
 *
 * Given `refresh` the wrapper is self-contained. Without it the wrapper
 * requires `refresh` from the client's config, so an SDK can demand
 * re-authentication without knowing how its consumer restores credentials;
 * `refresh: false` there lets 401s through.
 */
export function withReauth(refresh: Refresh): Wrapper;
export function withReauth(): Wrapper<ReauthRequirement>;
export function withReauth(inline?: Refresh): Wrapper<ReauthRequirement> {
  const wrapper = <A extends unknown[], R>(
    next: Handler<A, R>,
    meta: CallMeta,
    ctx: Partial<ReauthRequirement>,
  ): Handler<A, R> => {
    const refresh = inline ?? ctx.refresh;
    if (refresh === undefined || refresh === false) return next;
    return async (...args) => {
      try {
        return await next(...args);
      } catch (error) {
        if (!(error instanceof UnauthorizedError)) throw error;
        await refresh(error, meta);
        return next(...args);
      }
    };
  };
  return inline === undefined ? defineWrapper(["refresh"], wrapper) : wrapper;
}
