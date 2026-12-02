# @openapi-press/client

The wiring layer that turns spec descriptors into live, typed API clients.

## The client model

An openapi-press client is a nested namespace tree of `@openapi-press/spec`
descriptors bound to a transport. `defineClient<paths>()` binds the generated
spec type once; its `build(tree, config)` walks the tree, replacing each
descriptor leaf with an `@openapi-press/call` callable whose signature is derived
from the spec — positional path params, query/body optionality, and the
success payload type. Errors are never returned: every failure throws from
the `@openapi-press/error` hierarchy.

The client stays focused on wiring: each invocation is a single transport
attempt, observed by the hooks. Behavior — retry, timeouts, whatever an
endpoint needs — is applied through `.with`; nothing is instrumented by
default. There are two places to apply it:

- **On the descriptor**, by the SDK author: `op(...).with(...)`. It is bound
  into every client built from the Press, and consumers cannot remove it.
- **On the bound call**, by whoever uses the client: `api.users.get.with(...)`.
  It lands outside whatever the author declared.

When an author's wrappers require something of the config — a cache store, a
refresh callback — the Press demands it: the config argument becomes
mandatory, a missing key is a compile error, and building the client without
it throws, naming each missing key and the endpoints that need it.

Configuration is two-tier. `ClientConfig` applies to every call a client
makes (base URL, fetch, headers, logger, hooks, error mapping); `CallConfig`
rides on an individual call's trailing options (`signal`, `headers`) and
wins on conflict.

## Usage

```ts
import { definePress } from "@openapi-press/client";
import type { paths } from "./schema.gen";

const { op, client } = definePress<paths>();

// A Press: minimal config in, usable client out. Export it — apps and
// integrations decide the config; the SDK owns the shape.
export const createApi = client({
  users: {
    list: op("get", "/users"),
    get: op("get", "/users/{user_id}"),
  },
});

const api = createApi({ baseUrl: "https://api.example.com" });
const user = await api.users.get("user-123");
```

An SDK that enforces behavior declares it on its descriptors:

```ts
import { withCache, withReauth, withRetry } from "@openapi-press/call";

const retry = withRetry();

export const createApi = client({
  users: {
    list: op("get", "/users").with(retry, withCache(30_000)),
    get: op("get", "/users/{user_id}").with(withReauth(), retry),
  },
});

createApi({ baseUrl }); // compile error, and throws: cache, refresh missing

const api = createApi({
  baseUrl,
  cache: memoryCache(),
  refresh: () => tokenStore.refresh(),
});

// Running without a piece is the consumer's explicit choice, never a default.
const uncached = createApi({ baseUrl, cache: false, refresh });
```

Request bodies are sent as JSON unless the descriptor says otherwise. When
the API takes a form, name the media type as `op`'s third argument — it must
be one the operation's `requestBody` lists, and it selects that media type's
schema as the body's type:

```ts
export const createApi = client({
  auth: {
    token: op("post", "/token", "application/x-www-form-urlencoded"),
  },
  users: {
    setAvatar: op("put", "/users/{user_id}/avatar", "multipart/form-data"),
  },
});

await api.auth.token({ body: { grant_type: "client_credentials" } });
await api.users.setAvatar("user-123", { body: { file, caption: "me" } });
```

Fields are encoded the way OpenAPI describes by default: an array repeats
its name once per item, `undefined` and `null` are left out, and a nested
object is written as JSON. A multipart body takes a `Blob` or `File` in any
field the spec types as a string (openapi-typescript types binary fields that
way) and sends it as a file part. Either form type also accepts a ready-made
`URLSearchParams` / `FormData`. Any other declared media type is sent as
given — or as JSON, if it is a JSON type — under that `Content-Type`.

A consumer's own `.with` wraps outside the author's, so stacking the same
behavior multiplies it: a consumer `withRetry` over an author `withRetry`
retries each of the author's sequences.

The lower-level pieces remain available when a Press is not the right shape:
`defineSpec` + `defineClient().build(tree, config)` compose the same client
step by step, and endpoints can be instrumented per call site:

```ts
import { withRetry, withTimeout } from "@openapi-press/call";

const retry = withRetry();
const getUser = api.users.get.with(retry, withTimeout(5000));
```

## API

- `definePress<Paths>()` — the authoring kit: `op(method, path,
contentType?)` for spec-checked descriptors that take wrappers through
  `.with`, `client(tree)` to capture a
  tree into a `Press<T, Req>` — the config-accepting client factory
  integrations consume.
- `defineClient<Paths>()` — binds a generated `paths` type; returns a
  `ClientBuilder` whose `build(tree, config?)` turns a descriptor tree into a
  typed client.
- `makeClient(tree, config?)` — binds a descriptor tree without the typed
  layer; the machine-facing counterpart to `defineClient`. Throws when the
  tree's wrappers require config that is missing.
- `makePressOp(descriptor)` — gives a plain descriptor the `.with`
  combinator.
- `serializeBody(body, contentType)` — encodes a request body as a media
  type, as the transport does for a descriptor that declares one.
- `PressOp<M, P, Req>` / `TreeRequirements<Tree>` / `PressConfig<Req>` /
  `ConfigArg<Req>` — the requirement plumbing between descriptors and the
  Press.
- `ClientConfig` / `CallConfig` — the two configuration tiers.
- `Hooks` — observe-only lifecycle hooks, firing around each transport
  attempt with the real `Request`/`Response`.
- `Bound<Paths, Tree>` / `BoundMethod<Paths, M, P>` / `CallOptions<Op>` /
  `OptionsArg<Op>` — the call-signature composition over the spec's derived
  types.
