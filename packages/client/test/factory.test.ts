import { withRetry, withTimeout } from "@openapi-press/call";
import type { Call } from "@openapi-press/call";
import {
  NetworkError,
  NotFoundError,
  ServerError,
  TimeoutError,
} from "@openapi-press/error";
import { defineSpec } from "@openapi-press/spec";
import { describe, expect, it } from "vitest";

import { makeClient } from "../src/factory";
import type { ClientConfig } from "../src/types";
import { jsonResponse, makeFetch } from "./fixture";
import type { paths } from "./fixture";

const { op } = defineSpec<paths>();

const tree = {
  users: {
    list: op("get", "/users"),
    get: op("get", "/users/{user_id}"),
    create: op("post", "/users"),
    setAvatar: op("put", "/users/{user_id}/avatar", "multipart/form-data"),
    setAvatarUrl: op("put", "/users/{user_id}/avatar", "application/json"),
    accounts: {
      unlink: op("delete", "/users/{user_id}/accounts/{account_id}"),
    },
  },
  token: op("post", "/token", "application/x-www-form-urlencoded"),
};

/** The bound tree as the factory produces it, before the typed layer. */
type Fn = Call<unknown[], unknown>;
interface TestClient {
  users: {
    list: Fn;
    get: Fn;
    create: Fn;
    setAvatar: Fn;
    setAvatarUrl: Fn;
    accounts: { unlink: Fn };
  };
  token: Fn;
}

const build = (config: ClientConfig): TestClient =>
  makeClient(tree, {
    baseUrl: "https://api.test",
    ...config,
  }) as unknown as TestClient;

describe("makeClient", () => {
  it("binds descriptor leaves and preserves namespace nesting", async () => {
    const { fetch, requests } = makeFetch(() =>
      jsonResponse(200, [{ id: "u1", name: "Ada" }]),
    );
    const client = build({ fetch });
    const users = await client.users.list();
    expect(users).toEqual([{ id: "u1", name: "Ada" }]);
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url).toBe("https://api.test/users");
  });

  it("carries the descriptor as call meta", () => {
    const client = build({});
    expect(client.users.get.meta).toEqual({
      method: "get",
      path: "/users/{user_id}",
    });
  });

  it("substitutes positional args into the path template, in order", async () => {
    const { fetch, requests } = makeFetch(() =>
      jsonResponse(200, { ok: true }),
    );
    const client = build({ fetch });
    await client.users.get("u1");
    await client.users.accounts.unlink("u1", "a1");
    expect(requests[0]?.url).toBe("https://api.test/users/u1");
    expect(requests[1]?.url).toBe("https://api.test/users/u1/accounts/a1");
  });

  it("serializes query params", async () => {
    const { fetch, requests } = makeFetch(() => jsonResponse(200, []));
    const client = build({ fetch });
    await client.users.list({ query: { limit: 5, offset: 10 } });
    expect(requests[0]?.url).toBe("https://api.test/users?limit=5&offset=10");
  });

  it("sends the body as JSON", async () => {
    const { fetch, requests } = makeFetch(() =>
      jsonResponse(201, { id: "u2", name: "Grace" }),
    );
    const client = build({ fetch });
    const created = await client.users.create({ body: { name: "Grace" } });
    expect(created).toEqual({ id: "u2", name: "Grace" });
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.body).toBe(JSON.stringify({ name: "Grace" }));
  });

  it("labels an undeclared body as JSON", async () => {
    const { fetch, requests } = makeFetch(() => jsonResponse(201, {}));
    await build({ fetch }).users.create({ body: { name: "Grace" } });
    expect(requests[0]?.headers.get("content-type")).toBe("application/json");
  });

  it("sends a body declared as a URL-encoded form as form fields", async () => {
    const { fetch, requests } = makeFetch(() =>
      jsonResponse(200, { access_token: "t" }),
    );
    const client = build({ fetch });
    await client.token({
      body: { grant_type: "client_credentials", scope: ["read", "write"] },
    });
    expect(requests[0]?.headers.get("content-type")).toBe(
      "application/x-www-form-urlencoded",
    );
    expect(requests[0]?.body).toBe(
      "grant_type=client_credentials&scope=read&scope=write",
    );
  });

  it("sends a body declared as multipart as form data with file parts", async () => {
    let form: FormData | undefined;
    const { fetch, requests } = makeFetch(async (request) => {
      form = await request.formData();
      return jsonResponse(200, { id: "u1", name: "Ada" });
    });
    const client = build({ fetch });
    const file = new Blob(["png-bytes"], { type: "image/png" });
    await client.users.setAvatar("u1", { body: { file, caption: "me" } });
    // fetch writes the header itself: it carries the boundary.
    expect(requests[0]?.headers.get("content-type")).toMatch(
      /^multipart\/form-data; boundary=/,
    );
    expect(form?.get("caption")).toBe("me");
    const part = form?.get("file");
    expect(part).toBeInstanceOf(Blob);
    expect((part as Blob).type).toBe("image/png");
    await expect((part as Blob).text()).resolves.toBe("png-bytes");
  });

  it("encodes the same endpoint by whichever media type was declared", async () => {
    const { fetch, requests } = makeFetch(() =>
      jsonResponse(200, { id: "u1", name: "Ada" }),
    );
    const client = build({ fetch });
    await client.users.setAvatarUrl("u1", { body: { url: "https://x.test" } });
    expect(requests[0]?.headers.get("content-type")).toBe("application/json");
    expect(requests[0]?.body).toBe(JSON.stringify({ url: "https://x.test" }));
  });

  it("keeps a content type the caller set on the call", async () => {
    const { fetch, requests } = makeFetch(() => jsonResponse(200, {}));
    const client = build({ fetch, headers: { "x-client": "1" } });
    await client.token({
      body: { grant_type: "password" },
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=utf-8",
      },
    });
    expect(requests[0]?.headers.get("content-type")).toBe(
      "application/x-www-form-urlencoded; charset=utf-8",
    );
    expect(requests[0]?.headers.get("x-client")).toBe("1");
    expect(requests[0]?.body).toBe("grant_type=password");
  });

  it("merges call headers over client headers", async () => {
    const { fetch, requests } = makeFetch(() => jsonResponse(200, []));
    const client = build({ fetch, headers: { "x-client": "1" } });
    await client.users.list({ headers: { "x-call": "2" } });
    expect(requests[0]?.headers.get("x-client")).toBe("1");
    expect(requests[0]?.headers.get("x-call")).toBe("2");
  });

  it("throws the status-appropriate error carrying the API's code", async () => {
    const { fetch } = makeFetch(() =>
      jsonResponse(404, { code: "USER_NOT_FOUND", message: "no such user" }),
    );
    const client = build({ fetch });
    const error = await client.users.get("u1").then(
      () => {
        throw new Error("expected rejection");
      },
      (thrown: unknown) => thrown as NotFoundError,
    );
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.status).toBe(404);
    expect(error.code).toBe("USER_NOT_FOUND");
    expect(error.message).toBe("no such user");
    expect(error.method).toBe("get");
    expect(error.path).toBe("/users/{user_id}");
  });

  it("normalizes a thrown fetch into a NetworkError", async () => {
    const failing = (): Promise<Response> => {
      throw new TypeError("fetch failed");
    };
    const client = build({ fetch: failing });
    await expect(client.users.list()).rejects.toBeInstanceOf(NetworkError);
  });

  it("makes a single attempt per invocation", async () => {
    const { fetch, requests } = makeFetch(() => jsonResponse(503, {}));
    const client = build({ fetch });
    await expect(client.users.list()).rejects.toBeInstanceOf(ServerError);
    expect(requests).toHaveLength(1);
  });

  it("composes with call wrappers through .with", async () => {
    const { fetch, requests } = makeFetch((_request, attempt) =>
      attempt < 3 ? jsonResponse(503, {}) : jsonResponse(200, []),
    );
    const client = build({ fetch });
    const listWithRetry = client.users.list.with(withRetry({ backoffMs: 1 }));
    await expect(listWithRetry()).resolves.toEqual([]);
    expect(requests).toHaveLength(3);
  });

  it("fires the hooks around each transport attempt", async () => {
    const events: string[] = [];
    const { fetch } = makeFetch(() =>
      jsonResponse(503, { code: "UNAVAILABLE", message: "down" }),
    );
    const client = build({
      fetch,
      hooks: {
        onRequest: ({ method, path }) => {
          events.push(`req ${method} ${path}`);
        },
        onResponse: ({ response }) => {
          events.push(`res ${response.status}`);
        },
        onError: ({ error }) => {
          events.push(`err ${error.name}`);
        },
      },
    });
    await expect(
      client.users.list.with(withRetry({ attempts: 1, backoffMs: 1 }))(),
    ).rejects.toBeInstanceOf(ServerError);
    expect(events).toEqual([
      "req GET /users",
      "res 503",
      "err ServerError",
      "req GET /users",
      "res 503",
      "err ServerError",
    ]);
  });

  it("throws the mapped error when mapError returns one", async () => {
    const { fetch } = makeFetch(() => jsonResponse(500, {}));
    const client = build({
      fetch,
      mapError: (error) => new Error(`mapped ${error.name}`),
    });
    await expect(client.users.list()).rejects.toThrow("mapped ServerError");
  });

  it("throws the original error when mapError returns undefined", async () => {
    const { fetch } = makeFetch(() => jsonResponse(500, {}));
    const client = build({ fetch, mapError: () => undefined });
    await expect(client.users.list()).rejects.toBeInstanceOf(ServerError);
  });

  it("forwards a per-call abort signal to the transport", async () => {
    let aborted: boolean | undefined;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      aborted = new Request(input, init).signal.aborted;
      return jsonResponse(200, []);
    };
    const client = build({ fetch });
    await client.users.list({ signal: AbortSignal.abort() });
    expect(aborted).toBe(true);
  });

  it("aborts the request when a timeout runs out", async () => {
    let signal: AbortSignal | undefined;
    const fetch: typeof globalThis.fetch = (input, init) => {
      signal = new Request(input, init).signal;
      return new Promise(() => {});
    };
    const client = build({ fetch });
    const get = client.users.get.with(withTimeout(10));
    await expect(get("42")).rejects.toBeInstanceOf(TimeoutError);
    expect(signal?.aborted).toBe(true);
  });

  it("skips tree values that are neither descriptors nor namespaces", () => {
    const bound = makeClient(
      { users: { list: op("get", "/users") }, version: "1.0" } as object,
      { baseUrl: "https://api.test" },
    ) as { users: { list: Fn }; version?: unknown };
    expect(bound.users.list.meta).toEqual({ method: "get", path: "/users" });
    expect("version" in bound).toBe(false);
  });
});
