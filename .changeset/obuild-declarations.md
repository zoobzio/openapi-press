---
"openapi-press": patch
"@openapi-press/spec": patch
"@openapi-press/error": patch
"@openapi-press/call": patch
"@openapi-press/client": patch
"@openapi-press/nuxt": patch
---

Build with obuild instead of unbuild. Type declarations now ship as `.d.mts` only; the `types` field and every `exports` entry point at the new files, so imports through the package entry points are unaffected.
