# @openapi-press/client

## 0.1.3

### Patch Changes

- [`9c83f4d`](https://github.com/zoobzio/openapi-press/commit/9c83f4d3f806809124696925444cf6ae99c8f6b4) Thanks [@zoobzio](https://github.com/zoobzio)! - Request bodies can be sent as forms. `op(method, path, contentType)` declares the media type an operation's body is sent as — it must be one the spec lists for that operation — and the client encodes the body to match: `application/x-www-form-urlencoded` and `multipart/form-data` as form fields (arrays repeat their name, `undefined`/`null` are skipped, nested objects are written as JSON, a `Blob`/`File` becomes a file part), JSON media types as JSON, anything else as given. The `Content-Type` header follows the declaration.

  Declaring a media type also narrows the call's `body` to that media type's schema. A multipart body accepts a `Blob` in any string field, and both form types accept a ready-made `FormData` / `URLSearchParams`. Descriptors without a declared media type behave as before: the body is JSON.

- [`b2639ed`](https://github.com/zoobzio/openapi-press/commit/b2639ed8875b8324ac5f051422c4a7f42ee06242) Thanks [@zoobzio](https://github.com/zoobzio)! - A client can be given its own circuit breaker state: `circuit` in the client config, made with `circuitState()`. Left out, a `withCircuitBreaker` instance keeps its own state as before, shared by every client it is bound into; supplied, that client's breakers count there instead. An SDK that shares one breaker across the process no longer needs a second factory to get an isolated one for a test.

  `isTransient` now accepts `TimeoutError`, so the default retry and circuit breaker policies count an attempt that ran out of the budget `withTimeout` gave it. A timeout placed outside the retry still bounds the whole sequence. Pass your own `on` to keep timeouts final.

  `ConfigOf<typeof createSdk>` and `ClientOf<typeof createSdk>` read the config and the client types off a `Press`.

  `withTimeout` now cancels what it bounds: the call is handed an abort signal in its trailing options, aborted when the budget runs out, so the request is dropped instead of running on unobserved. A signal the caller passed still cancels the call. The abandoned attempt surfaces to `hooks.onError` as an `AbortError`. `withSignal` and `signalOf` are exported for wrappers that cancel in the same way.

- [`e3657b1`](https://github.com/zoobzio/openapi-press/commit/e3657b1e96747ea6072141eebfef23c807ec3cb2) Thanks [@zoobzio](https://github.com/zoobzio)! - Build with obuild instead of unbuild. Type declarations now ship as `.d.mts` only; the `types` field and every `exports` entry point at the new files, so imports through the package entry points are unaffected.

- Updated dependencies [[`9c83f4d`](https://github.com/zoobzio/openapi-press/commit/9c83f4d3f806809124696925444cf6ae99c8f6b4), [`b2639ed`](https://github.com/zoobzio/openapi-press/commit/b2639ed8875b8324ac5f051422c4a7f42ee06242), [`e3657b1`](https://github.com/zoobzio/openapi-press/commit/e3657b1e96747ea6072141eebfef23c807ec3cb2)]:
  - @openapi-press/spec@0.1.3
  - @openapi-press/call@0.1.3
  - @openapi-press/error@0.1.3

## 0.1.2

### Patch Changes

- [`15d69b8`](https://github.com/zoobzio/openapi-press/commit/15d69b8a271b0be2d993b97d9c52dcea58e2da98) Thanks [@zoobzio](https://github.com/zoobzio)! - SDK authors can enforce behavior by declaring wrappers on descriptors: `op(...).with(...)` binds them into every client built from the Press, inside anything a consumer adds.

  Wrappers can require config from whoever builds the client. `Wrapper<Req>` receives the client config as a third `ctx` argument, `defineWrapper` declares custom requirements, and a `Press` whose descriptors carry requirements demands them: a missing key is a compile error and a throw when the client is built. Passing `false` for a shipped requirement is the explicit opt-out. `usePress` in `@openapi-press/nuxt` carries the same requirement through its config argument, and supplies `cache` itself: one store per client per request on the server, one per client per app in the browser.

  **Breaking:** `withCache(ttl)` no longer keeps a private store. It requires `cache` from the client config, or takes one inline via `withCache(ttl, { store })`; `memoryCache()` is the in-process store. Its second argument is now an options object (`{ key, store }`) instead of a key function. `withReauth()` without a callback requires `refresh` from the client config; `withReauth(refresh)` is unchanged. `withDedupe` now keeps in-flight promises per client instead of per wrapper instance, so one instance applied across clients no longer shares responses between them.

- Updated dependencies [[`15d69b8`](https://github.com/zoobzio/openapi-press/commit/15d69b8a271b0be2d993b97d9c52dcea58e2da98)]:
  - @openapi-press/call@0.1.2
  - @openapi-press/spec@0.1.2
  - @openapi-press/error@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [[`d723055`](https://github.com/zoobzio/openapi-press/commit/d7230550621365acca02b02f3cf31f96322450d5)]:
  - @openapi-press/spec@0.1.1
  - @openapi-press/error@0.1.1
  - @openapi-press/call@0.1.1

## 0.1.0

### Minor Changes

- alpha release

### Patch Changes

- Updated dependencies []:
  - @openapi-press/call@0.1.0
  - @openapi-press/error@0.1.0
  - @openapi-press/spec@0.1.0
