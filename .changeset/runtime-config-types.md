---
"@openapi-press/nuxt": patch
---

Stop re-declaring the module's runtime-config keys in the generated types. The extra `nuxt/schema` augmentation could make Nuxt's own `RuntimeConfig` and `PublicRuntimeConfig` declarations recursive, which typed every other runtime-config key in the app as `unknown`. Nuxt already types `press` from the values the module sets, so `useRuntimeConfig().press` and `.public.press` stay typed.
