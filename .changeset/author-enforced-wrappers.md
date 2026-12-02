---
"@openapi-press/call": patch
"@openapi-press/client": patch
"@openapi-press/nuxt": patch
---

SDK authors can enforce behavior by declaring wrappers on descriptors: `op(...).with(...)` binds them into every client built from the Press, inside anything a consumer adds.

Wrappers can require config from whoever builds the client. `Wrapper<Req>` receives the client config as a third `ctx` argument, `defineWrapper` declares custom requirements, and a `Press` whose descriptors carry requirements demands them: a missing key is a compile error and a throw when the client is built. Passing `false` for a shipped requirement is the explicit opt-out. `usePress` in `@openapi-press/nuxt` carries the same requirement through its config argument, and supplies `cache` itself: one store per client per request on the server, one per client per app in the browser.

**Breaking:** `withCache(ttl)` no longer keeps a private store. It requires `cache` from the client config, or takes one inline via `withCache(ttl, { store })`; `memoryCache()` is the in-process store. Its second argument is now an options object (`{ key, store }`) instead of a key function. `withReauth()` without a callback requires `refresh` from the client config; `withReauth(refresh)` is unchanged. `withDedupe` now keeps in-flight promises per client instead of per wrapper instance, so one instance applied across clients no longer shares responses between them.
