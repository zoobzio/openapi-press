---
"@openapi-press/call": patch
"@openapi-press/client": patch
---

A client can be given its own circuit breaker state: `circuit` in the client config, made with `circuitState()`. Left out, a `withCircuitBreaker` instance keeps its own state as before, shared by every client it is bound into; supplied, that client's breakers count there instead. An SDK that shares one breaker across the process no longer needs a second factory to get an isolated one for a test.

`isTransient` now accepts `TimeoutError`, so the default retry and circuit breaker policies count an attempt that ran out of the budget `withTimeout` gave it. A timeout placed outside the retry still bounds the whole sequence. Pass your own `on` to keep timeouts final.

`ConfigOf<typeof createSdk>` and `ClientOf<typeof createSdk>` read the config and the client types off a `Press`.

`withTimeout` now cancels what it bounds: the call is handed an abort signal in its trailing options, aborted when the budget runs out, so the request is dropped instead of running on unobserved. A signal the caller passed still cancels the call. The abandoned attempt surfaces to `hooks.onError` as an `AbortError`. `withSignal` and `signalOf` are exported for wrappers that cancel in the same way.
