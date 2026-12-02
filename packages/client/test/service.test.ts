import {
  defineWrapper,
  memoryCache,
  withCache,
  withReauth,
  withRetry,
} from "@openapi-press/call";
import type {
  CacheRequirement,
  ReauthRequirement,
  Wrapper,
} from "@openapi-press/call";
import { UnauthorizedError } from "@openapi-press/error";
import { defineSpec, isOp } from "@openapi-press/spec";
import type { Operation } from "@openapi-press/spec";
import { describe, expect, expectTypeOf, it } from "vitest";

import { defineClient, definePress } from "../src/service";
import type {
  CallOptions,
  ClientConfig,
  Press,
  PressOp,
  TreeRequirements,
} from "../src/types";
import { jsonResponse, makeFetch } from "./fixture";
import type { User, paths } from "./fixture";

const { op } = defineSpec<paths>();
const { build } = defineClient<paths>();

const tree = {
  users: {
    list: op("get", "/users"),
    get: op("get", "/users/{user_id}"),
    create: op("post", "/users"),
  },
};

describe("defineClient", () => {
  it("builds a live client from a namespace tree", async () => {
    const { fetch } = makeFetch(() =>
      jsonResponse(200, { id: "u1", name: "Ada" }),
    );
    const client = build(tree, { baseUrl: "https://api.test", fetch });
    await expect(client.users.get("u1")).resolves.toEqual({
      id: "u1",
      name: "Ada",
    });
  });

  it("carries the spec-derived signatures through to the built client", () => {
    const client = build(tree);
    type GetOp = Operation<paths, "get", "/users/{user_id}">;
    type CreateOp = Operation<paths, "post", "/users">;
    expectTypeOf(client.users.get).parameters.toEqualTypeOf<
      [user_id: string, options?: CallOptions<GetOp>]
    >();
    expectTypeOf(client.users.create).parameters.toEqualTypeOf<
      [options: CallOptions<CreateOp>]
    >();
    expectTypeOf(client.users.list).returns.toEqualTypeOf<Promise<User[]>>();
  });

  it("exposes .with on every endpoint, preserving the signature", () => {
    const client = build(tree);
    expectTypeOf(client.users.get.with()).toEqualTypeOf<
      typeof client.users.get
    >();
  });
});

describe("definePress", () => {
  const press = definePress<paths>();
  const createApi = press.client({
    users: {
      list: press.op("get", "/users"),
      get: press.op("get", "/users/{user_id}"),
    },
  });

  it("produces spec-checked descriptors through op", () => {
    expect(isOp(press.op("get", "/users"))).toBe(true);
  });

  it("declares a body's media type through op, keeping .with", async () => {
    const token = press.op(
      "post",
      "/token",
      "application/x-www-form-urlencoded",
    );
    expect(token.contentType).toBe("application/x-www-form-urlencoded");
    expect(token.with().contentType).toBe("application/x-www-form-urlencoded");
    // @ts-expect-error — /token takes a URL-encoded form, not multipart
    void (() => press.op("post", "/token", "multipart/form-data"));

    const { fetch, requests } = makeFetch(() =>
      jsonResponse(200, { access_token: "t" }),
    );
    const api = press.client({
      token,
      avatar: press
        .op("put", "/users/{user_id}/avatar", "multipart/form-data")
        .with(),
    })({ baseUrl: "https://api.test", fetch });

    expectTypeOf(api.token)
      .parameter(0)
      .toEqualTypeOf<
        CallOptions<
          Operation<paths, "post", "/token">,
          "application/x-www-form-urlencoded"
        >
      >();
    expectTypeOf(api.avatar)
      .parameter(1)
      .toHaveProperty("body")
      .toEqualTypeOf<
        { file: string | Blob; caption?: string | Blob } | FormData
      >();
    // @ts-expect-error — the JSON variant's body is not this descriptor's
    void (() => api.avatar("u1", { body: { url: "https://x.test" } }));

    await expect(
      api.token({ body: { grant_type: "client_credentials" } }),
    ).resolves.toEqual({ access_token: "t" });
    expect(requests[0]?.body).toBe("grant_type=client_credentials");
  });

  it("captures a tree into a config-accepting factory", async () => {
    const { fetch, requests } = makeFetch(() =>
      jsonResponse(200, { id: "u1", name: "Ada" }),
    );
    const api = createApi({ baseUrl: "https://api.test", fetch });
    await expect(api.users.get("u1")).resolves.toEqual({
      id: "u1",
      name: "Ada",
    });
    expect(requests[0]?.url).toBe("https://api.test/users/u1");
  });

  it("yields independent clients per config", async () => {
    const a = makeFetch(() => jsonResponse(200, []));
    const b = makeFetch(() => jsonResponse(200, []));
    await createApi({ baseUrl: "https://a.test", fetch: a.fetch }).users.list();
    await createApi({ baseUrl: "https://b.test", fetch: b.fetch }).users.list();
    expect(a.requests[0]?.url).toBe("https://a.test/users");
    expect(b.requests[0]?.url).toBe("https://b.test/users");
  });

  it("types the factory as a Press over the bound tree", () => {
    expectTypeOf(createApi).parameters.toEqualTypeOf<[config?: ClientConfig]>();
    expectTypeOf(createApi).toMatchTypeOf<
      Press<ReturnType<typeof createApi>>
    >();
    const api = createApi();
    expectTypeOf(api.users.list).returns.toEqualTypeOf<Promise<User[]>>();
  });
});

describe("descriptor .with", () => {
  const press = definePress<paths>();

  /** A wrapper that logs entry under `name`, for order assertions. */
  const trace =
    (name: string, log: string[]): Wrapper =>
    (next) =>
    async (...args) => {
      log.push(name);
      return next(...args);
    };

  it("derives a new descriptor, leaving the original untouched", () => {
    const plain = press.op("get", "/users");
    const retried = plain.with(withRetry());
    expect(plain.wrappers).toHaveLength(0);
    expect(retried.wrappers).toHaveLength(1);
    expect(isOp(retried)).toBe(true);
    expect(retried.method).toBe("get");
    expect(retried.path).toBe("/users");
  });

  it("binds the declared wrappers into every client built from it", async () => {
    const createApi = press.client({
      users: {
        list: press.op("get", "/users").with(withRetry({ backoffMs: 1 })),
      },
    });
    const { fetch, requests } = makeFetch((_request, attempt) =>
      attempt < 3 ? jsonResponse(503, {}) : jsonResponse(200, []),
    );
    const api = createApi({ baseUrl: "https://api.test", fetch });
    await expect(api.users.list()).resolves.toEqual([]);
    expect(requests).toHaveLength(3);
  });

  it("orders wrappers like a call does, with later additions outside", async () => {
    const log: string[] = [];
    const createApi = press.client({
      list: press
        .op("get", "/users")
        .with(trace("a", log), trace("b", log))
        .with(trace("c", log)),
    });
    const { fetch } = makeFetch(() => jsonResponse(200, []));
    const api = createApi({ baseUrl: "https://api.test", fetch });
    await api.list.with(trace("consumer", log))();
    expect(log).toEqual(["consumer", "c", "a", "b"]);
  });

  it("does not change the bound call's signature", () => {
    const plain = press.client({ get: press.op("get", "/users/{user_id}") });
    const wrapped = press.client({
      get: press.op("get", "/users/{user_id}").with(withRetry()),
    });
    expectTypeOf(wrapped().get).toEqualTypeOf(plain().get);
  });
});

describe("requirements", () => {
  const press = definePress<paths>();
  const createApi = press.client({
    users: {
      list: press.op("get", "/users").with(withRetry(), withCache(1000)),
      get: press.op("get", "/users/{user_id}").with(withReauth()),
      create: press.op("post", "/users"),
    },
  });

  it("accumulates on the descriptor type", () => {
    expectTypeOf(press.op("get", "/users")).toEqualTypeOf<
      PressOp<"get", "/users">
    >();
    expectTypeOf(
      press.op("get", "/users").with(withRetry(), withCache(1000)),
    ).toEqualTypeOf<PressOp<"get", "/users", object & CacheRequirement>>();
    expectTypeOf(
      press.op("get", "/users").with(withCache(1000)).with(withReauth()),
    ).toMatchTypeOf<
      PressOp<"get", "/users", CacheRequirement & ReauthRequirement>
    >();
  });

  it("collects across the tree, nesting included", () => {
    type Tree = {
      a: PressOp<"get", "/users", CacheRequirement>;
      nested: { b: PressOp<"get", "/users", ReauthRequirement> };
      plain: PressOp<"get", "/users">;
    };
    expectTypeOf<TreeRequirements<Tree>>().toMatchTypeOf<
      CacheRequirement & ReauthRequirement
    >();
    expectTypeOf<CacheRequirement & ReauthRequirement>().toMatchTypeOf<
      TreeRequirements<Tree>
    >();
    expectTypeOf<
      TreeRequirements<{ plain: PressOp<"get", "/users"> }>
    >().toEqualTypeOf<object>();
    expectTypeOf<
      TreeRequirements<Record<never, never>>
    >().toEqualTypeOf<object>();
  });

  it("makes the factory's config mandatory, with every required key", () => {
    expectTypeOf(createApi).toMatchTypeOf<
      Press<ReturnType<typeof createApi>, CacheRequirement & ReauthRequirement>
    >();
    expectTypeOf(createApi).parameter(0).toMatchTypeOf<ClientConfig>();
    expectTypeOf(createApi).parameter(0).toHaveProperty("cache");
    expectTypeOf(createApi).parameter(0).toHaveProperty("refresh");

    // @ts-expect-error -- config is required
    expect(() => createApi()).toThrow();
    // @ts-expect-error -- cache and refresh are missing
    expect(() => createApi({ baseUrl: "https://api.test" })).toThrow();
    expect(() =>
      // @ts-expect-error -- refresh is missing
      createApi({ baseUrl: "https://api.test", cache: memoryCache() }),
    ).toThrow();
  });

  it("names every missing key and the endpoints that need it", () => {
    const build = createApi as unknown as (config?: ClientConfig) => unknown;
    expect(() => build({})).toThrow(
      'openapi-press: client config is missing "cache" (required by GET /users); "refresh" (required by GET /users/{user_id}).',
    );
  });

  it("fails at construction, before any request", () => {
    const { fetch, requests } = makeFetch(() => jsonResponse(200, []));
    const build = createApi as unknown as (config?: ClientConfig) => unknown;
    expect(() => build({ fetch })).toThrow();
    expect(requests).toHaveLength(0);
  });

  it("builds once the config supplies them, and uses what it was given", async () => {
    let token = "stale";
    const { fetch, requests } = makeFetch((request) => {
      if (request.url.endsWith("/users")) return jsonResponse(200, []);
      return token === "fresh"
        ? jsonResponse(200, { id: "u1", name: "Ada" })
        : jsonResponse(401, {});
    });
    const api = createApi({
      baseUrl: "https://api.test",
      fetch,
      cache: memoryCache(),
      refresh: () => {
        token = "fresh";
      },
    });
    await api.users.list();
    await api.users.list();
    expect(requests).toHaveLength(1);
    await expect(api.users.get("u1")).resolves.toEqual({
      id: "u1",
      name: "Ada",
    });
  });

  it("degrades only when the config says so explicitly", async () => {
    const { fetch, requests } = makeFetch((request) =>
      request.url.endsWith("/users")
        ? jsonResponse(200, [])
        : jsonResponse(401, {}),
    );
    const api = createApi({
      baseUrl: "https://api.test",
      fetch,
      cache: false,
      refresh: false,
    });
    await api.users.list();
    await api.users.list();
    expect(requests).toHaveLength(2);
    await expect(api.users.get("u1")).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("carries a custom wrapper's requirement the same way", async () => {
    interface Recorder {
      record(entry: string): void;
    }
    const withRecord = defineWrapper<{ recorder: Recorder }>(
      ["recorder"],
      (next, meta, ctx) =>
        async (...args) => {
          ctx.recorder.record(`${meta.method} ${meta.path}`);
          return next(...args);
        },
    );
    const createRecorded = press.client({
      list: press.op("get", "/users").with(withRecord),
    });
    expectTypeOf(createRecorded).parameter(0).toHaveProperty("recorder");
    // @ts-expect-error -- recorder is missing
    expect(() => createRecorded({})).toThrow('"recorder"');

    const entries: string[] = [];
    const { fetch } = makeFetch(() => jsonResponse(200, []));
    const api = createRecorded({
      baseUrl: "https://api.test",
      fetch,
      recorder: { record: (entry) => entries.push(entry) },
    });
    await api.list();
    expect(entries).toEqual(["get /users"]);
  });

  it("applies to defineClient's build as well", () => {
    const tree = { list: press.op("get", "/users").with(withCache(1000)) };
    // @ts-expect-error -- cache is missing
    expect(() => build(tree)).toThrow('"cache"');
    expect(() => build(tree, { cache: memoryCache() })).not.toThrow();
  });
});
