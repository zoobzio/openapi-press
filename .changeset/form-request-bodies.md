---
"@openapi-press/spec": patch
"@openapi-press/client": patch
---

Request bodies can be sent as forms. `op(method, path, contentType)` declares the media type an operation's body is sent as — it must be one the spec lists for that operation — and the client encodes the body to match: `application/x-www-form-urlencoded` and `multipart/form-data` as form fields (arrays repeat their name, `undefined`/`null` are skipped, nested objects are written as JSON, a `Blob`/`File` becomes a file part), JSON media types as JSON, anything else as given. The `Content-Type` header follows the declaration.

Declaring a media type also narrows the call's `body` to that media type's schema. A multipart body accepts a `Blob` in any string field, and both form types accept a ready-made `FormData` / `URLSearchParams`. Descriptors without a declared media type behave as before: the body is JSON.
