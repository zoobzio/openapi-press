# @openapi-press/call

Instrumented callables for API clients.

## The call model

A call is an async function carrying its endpoint meta (`method`, `path`) and
a `.with` combinator. A wrapper is a signature-preserving transform of the
call's handler — `(next, meta) => handler`. That one contract gives the whole
pattern: `.with(...wrappers)` derives a new call with the wrappers applied
(the original is untouched), wrappers compose freely, and extending the
system means writing a function.

Wrapper factories are named `with*`; the suggested pattern is to name the
instance after the behavior and apply it through `.with`:

```ts
const retry = withRetry();
const breaker = withCircuitBreaker();

const getUser = client.users.get.with(retry, breaker);
```

Composition order is positional: listed wrappers apply outside-in
(`with(a, b)` runs `a` around `b`), and a later `.with` wraps outside an
earlier one. Order matters — `withTimeout` outside `withRetry` bounds the
whole retried sequence; inside it, each attempt.

Stateful wrappers that own their state keep it in the factory's closure: one
instance applied to several endpoints shares state across them (one circuit
for the whole host); calling the factory per endpoint isolates it.

Nothing is instrumented by default. openapi-press ships the vocabulary; the SDK
author decides which endpoints carry which behavior.

## Requirements

Some behavior needs something only the client's builder can supply — where
cached results live, how credentials are restored. A wrapper declares that
as a **requirement**: `Wrapper<Req>` names the config keys it reads, and it
receives the config the call was bound with as its third argument,
`(next, meta, ctx)`.

Requirements travel with the wrapper. An SDK that applies one cannot be
built without a config that supplies it: the compiler rejects the config,
and the client throws on construction for anyone the compiler never sees.
Nothing waits for the first request.

The shipped wrappers require only what they are not handed inline:

| Call                        | Requires from config         |
| --------------------------- | ---------------------------- |
| `withCache(ttl)`            | `cache: CacheStore \| false` |
| `withCache(ttl, { store })` | nothing                      |
| `withReauth()`              | `refresh: Refresh \| false`  |
| `withReauth(refresh)`       | nothing                      |
| everything else             | nothing                      |

`false` is the builder choosing to run without the piece — the wrapper
becomes a pass-through. Omitting the key is always an error; degradation is
never silent.

A bound call's `.with` only takes wrappers that require nothing, so apply
the inline forms there.

## Usage

```ts
import {
  memoryCache,
  withCache,
  withReauth,
  withRetry,
  withTimeout,
} from "@openapi-press/call";

const retry = withRetry();
const reauth = withReauth(() => tokenStore.refresh());
const cache = withCache(30_000, { store: memoryCache() });

export const users = {
  list: client.users.list.with(reauth, retry, cache),
  get: client.users.get.with(reauth, retry, withTimeout(5000)),
};

// Writing a wrapper of your own is just a function.
import type { Wrapper } from "@openapi-press/call";

const measure =
  (record: (ms: number) => void): Wrapper =>
  (next) =>
  async (...args) => {
    const start = performance.now();
    try {
      return await next(...args);
    } finally {
      record(performance.now() - start);
    }
  };

// One that needs something from the client's config declares it.
import { defineWrapper } from "@openapi-press/call";

const withMetrics = defineWrapper<{ metrics: Recorder }>(
  ["metrics"],
  (next, meta, ctx) =>
    async (...args) => {
      const start = performance.now();
      try {
        return await next(...args);
      } finally {
        ctx.metrics.record(meta, performance.now() - start);
      }
    },
);
```

Requirement keys share the config's namespace with `ClientConfig` and with
each other, so name custom ones distinctly; `cache` and `refresh` belong to
the shipped wrappers.

## API

- `defineCall(handler, meta, ctx?)` — wraps a bare handler into a `Call` with
  `.with`; `ctx` is the config its wrappers receive.
- `defineWrapper<Req>(requires, wrapper)` — declares a wrapper that requires
  config keys.
- `withRetry(config?)` — retries failed attempts; defaults to idempotent
  reads (`GET`/`HEAD`) on transient errors, 2 retries, exponential backoff
  from 200ms. Every field is overridable, including the `on(error, meta)`
  predicate.
- `withTimeout(ms)` — bounds the call to a time budget, rejecting with
  `TimeoutError` and aborting the call through a signal in its trailing
  options, so the request is dropped rather than left running.
- `withSignal(meta, args, signal)` / `signalOf(meta, args)` — write and read
  the abort signal in an invocation's trailing options, for wrappers of your
  own that cancel what they wrap.
- `withDedupe(key?)` — shares one in-flight promise among identical
  concurrent calls from the same client; clients never share one.
- `withCache(ttlMs, { key?, store? })` — memoizes successful results for a
  window; failures are never cached. Requires `cache` unless given a `store`.
- `memoryCache()` — an in-process `CacheStore`. It is shared by every client
  handed the same one, so scope it to whoever may see the same responses:
  one per app in a browser, one per request on a server acting for many
  users.
- `withCircuitBreaker(config?)` — fails fast with `CircuitOpenError` after
  consecutive counted failures; probes after the cooldown. One instance is
  one breaker wherever it is applied; a client whose config supplies
  `circuit` counts there instead.
- `circuitState()` — a closed circuit to hand a client as `circuit`: a fresh
  one isolates the client's breakers, a shared one makes clients trip
  together.
- `withFallback(fn)` — resolves with `fn(error, meta)` instead of throwing.
- `withReauth(refresh?)` — on `UnauthorizedError`, runs the refresh once and
  replays the call. Requires `refresh` unless given one.
- `missingRequirements(wrappers, ctx)` — the required keys a config does not
  supply.
- `isTransient(error)` — the default retry/breaker predicate
  (`ServerError` / `RateLimitError` / `NetworkError` / `TimeoutError`),
  exported for reuse.
- `backoff(policy, retry)` — the exponential delay arithmetic.
- `callKey(meta, args)` — the default invocation key for dedupe/cache.
- `DEFAULT_RETRY` / `DEFAULT_CIRCUIT_BREAKER` — the built-in policies.
- `Call` / `Handler` / `Wrapper` / `AnyWrapper` / `CallMeta` / `CallKey` /
  `RetryPolicy` / `CircuitBreakerPolicy` / `CircuitState` — the contract
  types.
- `RequirementOf` / `Requirements` / `CacheRequirement` /
  `ReauthRequirement` / `CacheStore` / `CacheEntry` / `CacheOptions` /
  `Refresh` — the requirement types.
