# @openapi-press/spec

## 0.1.3

### Patch Changes

- [`9c83f4d`](https://github.com/zoobzio/openapi-press/commit/9c83f4d3f806809124696925444cf6ae99c8f6b4) Thanks [@zoobzio](https://github.com/zoobzio)! - Request bodies can be sent as forms. `op(method, path, contentType)` declares the media type an operation's body is sent as — it must be one the spec lists for that operation — and the client encodes the body to match: `application/x-www-form-urlencoded` and `multipart/form-data` as form fields (arrays repeat their name, `undefined`/`null` are skipped, nested objects are written as JSON, a `Blob`/`File` becomes a file part), JSON media types as JSON, anything else as given. The `Content-Type` header follows the declaration.

  Declaring a media type also narrows the call's `body` to that media type's schema. A multipart body accepts a `Blob` in any string field, and both form types accept a ready-made `FormData` / `URLSearchParams`. Descriptors without a declared media type behave as before: the body is JSON.

- [`e3657b1`](https://github.com/zoobzio/openapi-press/commit/e3657b1e96747ea6072141eebfef23c807ec3cb2) Thanks [@zoobzio](https://github.com/zoobzio)! - Build with obuild instead of unbuild. Type declarations now ship as `.d.mts` only; the `types` field and every `exports` entry point at the new files, so imports through the package entry points are unaffected.

## 0.1.2

## 0.1.1

### Patch Changes

- [`d723055`](https://github.com/zoobzio/openapi-press/commit/d7230550621365acca02b02f3cf31f96322450d5) Thanks [@zoobzio](https://github.com/zoobzio)! - Re-export transient types from `@openapi-press/spec`

## 0.1.0

### Minor Changes

- alpha release
