# @openapi-press/nuxt

## 0.1.3

### Patch Changes

- [`e3657b1`](https://github.com/zoobzio/openapi-press/commit/e3657b1e96747ea6072141eebfef23c807ec3cb2) Thanks [@zoobzio](https://github.com/zoobzio)! - Build with obuild instead of unbuild. Type declarations now ship as `.d.mts` only; the `types` field and every `exports` entry point at the new files, so imports through the package entry points are unaffected.

- Updated dependencies [[`e3657b1`](https://github.com/zoobzio/openapi-press/commit/e3657b1e96747ea6072141eebfef23c807ec3cb2)]:
  - openapi-press@0.1.3

## 0.1.2

### Patch Changes

- [`15d69b8`](https://github.com/zoobzio/openapi-press/commit/15d69b8a271b0be2d993b97d9c52dcea58e2da98) Thanks [@zoobzio](https://github.com/zoobzio)! - SDK authors can enforce behavior by declaring wrappers on descriptors: `op(...).with(...)` binds them into every client built from the Press, inside anything a consumer adds.

  Wrappers can require config from whoever builds the client. `Wrapper<Req>` receives the client config as a third `ctx` argument, `defineWrapper` declares custom requirements, and a `Press` whose descriptors carry requirements demands them: a missing key is a compile error and a throw when the client is built. Passing `false` for a shipped requirement is the explicit opt-out. `usePress` in `@openapi-press/nuxt` carries the same requirement through its config argument, and supplies `cache` itself: one store per client per request on the server, one per client per app in the browser.

  **Breaking:** `withCache(ttl)` no longer keeps a private store. It requires `cache` from the client config, or takes one inline via `withCache(ttl, { store })`; `memoryCache()` is the in-process store. Its second argument is now an options object (`{ key, store }`) instead of a key function. `withReauth()` without a callback requires `refresh` from the client config; `withReauth(refresh)` is unchanged. `withDedupe` now keeps in-flight promises per client instead of per wrapper instance, so one instance applied across clients no longer shares responses between them.

- Updated dependencies []:
  - openapi-press@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies []:
  - openapi-press@0.1.1

## 0.1.0

### Minor Changes

- alpha release

### Patch Changes

- Updated dependencies []:
  - openapi-press@0.1.0
