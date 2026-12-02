/**
 * The wiring core. It owns an openapi-fetch client, fires observability hooks
 * and logs, normalizes every failure through `@openapi-press/error`, and binds
 * descriptor trees into trees of `@openapi-press/call` callables. Each transport
 * call is a single attempt — behavior like retry composes above, through the
 * calls' `.with`. `makeClient` is the untyped implementation;
 * {@link defineClient} wraps it with the spec-derived types.
 */

import { defineCall, missingRequirements } from "@openapi-press/call";
import type { AnyWrapper, Wrapper } from "@openapi-press/call";
import type { PressError } from "@openapi-press/error";
import { errorFromException, errorFromResponse } from "@openapi-press/error";
import { extractParams, isOp } from "@openapi-press/spec";
import type { HttpMethod, MediaType, OpDescriptor } from "@openapi-press/spec";
import createOpenapiClient from "openapi-fetch";
import type { Middleware } from "openapi-fetch";

import { NOOP_LOGGER } from "./constant";
import type { BoundFn, ClientConfig, Logger, PressOp, Runtime } from "./types";
import { isMultipart, serializeBody } from "./util";

/** The trailing options bag as seen at runtime (types are enforced at the edge). */
interface RawOptions {
  query?: Record<string, unknown>;
  body?: unknown;
  signal?: AbortSignal;
  headers?: HeadersInit;
}

type OpenapiClient = ReturnType<typeof createOpenapiClient>;

/** Builds the transport and returns the binder that turns descriptors into calls. */
const makeRuntime = (config: ClientConfig): Runtime => {
  const logger = config.logger ?? NOOP_LOGGER;

  const client = createOpenapiClient({
    baseUrl: config.baseUrl ?? "",
    ...(config.fetch ? { fetch: config.fetch } : {}),
    ...(config.headers ? { headers: config.headers } : {}),
  });

  // Observe the request lifecycle with the real Request/Response objects
  // openapi-fetch builds.
  const middleware: Middleware = {
    onRequest: async ({ request, schemaPath }) => {
      logger.debug("request", { method: request.method, path: schemaPath });
      await config.hooks?.onRequest?.({
        method: request.method,
        path: schemaPath,
        request,
      });
      return undefined;
    },
    onResponse: async ({ request, response, schemaPath }) => {
      await config.hooks?.onResponse?.({
        method: request.method,
        path: schemaPath,
        request,
        response,
      });
      return undefined;
    },
  };
  client.use(middleware);

  const method = (
    httpMethod: string,
    path: string,
    contentType?: string,
  ): BoundFn => {
    const paramNames = extractParams(path);
    return async (...args: unknown[]): Promise<unknown> => {
      const pathValues = args.slice(0, paramNames.length);
      const options = (args[paramNames.length] as RawOptions | undefined) ?? {};

      const pathParams: Record<string, unknown> = {};
      paramNames.forEach((name, i) => {
        pathParams[name] = pathValues[i];
      });

      return execute(
        client,
        config,
        logger,
        httpMethod,
        path,
        pathParams,
        options,
        contentType,
      );
    };
  };

  return { method };
};

/**
 * Gives a descriptor the `.with` combinator. Wrappers are held outermost
 * first, so a later `.with` prepends: it wraps outside what is already there.
 */
export const makePressOp = <
  M extends HttpMethod,
  P extends string,
  C extends MediaType = MediaType,
>(
  descriptor: OpDescriptor<M, P, C>,
  wrappers: readonly AnyWrapper[] = [],
): PressOp<M, P, object, C> =>
  ({
    // The spread carries the descriptor's brand along with its fields.
    ...descriptor,
    wrappers,
    with: (...added: AnyWrapper[]) =>
      makePressOp(descriptor, [...added, ...wrappers]),
  }) as PressOp<M, P, object, C>;

/** The wrappers a descriptor declares; none for a plain one. */
const wrappersOf = (descriptor: OpDescriptor): readonly AnyWrapper[] =>
  (descriptor as Partial<PressOp>).wrappers ?? [];

/**
 * Walks the tree for config keys its wrappers require and the config does not
 * supply, mapping each to the endpoints that need it. Run before anything is
 * bound, so a misconfigured client reports every gap at once.
 */
const collectMissing = (
  tree: object,
  config: ClientConfig,
  missing = new Map<string, string[]>(),
): Map<string, string[]> => {
  for (const value of Object.values(tree)) {
    if (isOp(value)) {
      for (const key of missingRequirements(wrappersOf(value), config)) {
        const endpoints = missing.get(key) ?? [];
        endpoints.push(`${value.method.toUpperCase()} ${value.path}`);
        missing.set(key, endpoints);
      }
    } else if (typeof value === "object" && value !== null) {
      collectMissing(value, config, missing);
    }
  }
  return missing;
};

/**
 * Recursively replaces descriptors with bound calls, preserving nesting. Each
 * leaf becomes a `Call` carrying its descriptor as meta and the client config
 * as wrapper context, with the descriptor's own wrappers already applied —
 * so anything added later through `.with` lands outside them.
 */
const bindTree = (
  tree: object,
  runtime: Runtime,
  config: ClientConfig,
): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(tree)) {
    if (isOp(value)) {
      out[key] = defineCall(
        runtime.method(value.method, value.path, value.contentType),
        { method: value.method, path: value.path },
        config,
        // A call's `.with` takes wrappers that require nothing; these were
        // checked against the config before binding began.
      ).with(...(wrappersOf(value) as Wrapper[]));
    } else if (typeof value === "object" && value !== null) {
      out[key] = bindTree(value, runtime, config);
    }
  }
  return out;
};

/** A single transport attempt: build the request, run it, normalize failure. */
const execute = async (
  client: OpenapiClient,
  config: ClientConfig,
  logger: Logger,
  httpMethod: string,
  path: string,
  pathParams: Record<string, unknown>,
  options: RawOptions,
  contentType?: string,
): Promise<unknown> => {
  const init: Record<string, unknown> = {
    params:
      options.query !== undefined
        ? { path: pathParams, query: options.query }
        : { path: pathParams },
  };
  if (options.signal) init.signal = options.signal;
  if (options.headers) init.headers = options.headers;
  if (options.body !== undefined) {
    init.body = options.body;
    // An undeclared media type is left to openapi-fetch, which sends JSON.
    if (contentType !== undefined) {
      init.bodySerializer = (body: unknown) => serializeBody(body, contentType);
      // A multipart body names its own boundary: fetch has to write that
      // header itself. Everything else is labelled as declared, unless the
      // caller labelled it first.
      if (!isMultipart(contentType)) {
        const headers = new Headers(options.headers);
        if (!headers.has("Content-Type")) {
          headers.set("Content-Type", contentType);
        }
        init.headers = headers;
      }
    }
  }

  let error: PressError;
  try {
    // `request` is the generic (method, url, init) form of the client.
    const result = await client.request(
      httpMethod as "get",
      path as never,
      init as never,
    );
    if (result.error === undefined && result.response.ok) {
      return result.data;
    }
    error = errorFromResponse(httpMethod, path, result.response, result.error);
  } catch (cause) {
    error = errorFromException(httpMethod, path, cause);
  }

  await config.hooks?.onError?.({ method: httpMethod, path, error });
  logger.error("request failed", { method: httpMethod, path });

  const mapped = config.mapError?.(error);
  throw mapped ?? error;
};

/**
 * Binds a namespace tree of descriptors to a live runtime, returning the
 * untyped bound tree. The machine-facing counterpart to {@link defineClient}.
 *
 * Throws if the tree's wrappers require config the caller did not supply:
 * the typed layer rejects that at compile time, and this is the same check
 * for callers the compiler never sees.
 */
export const makeClient = (
  tree: object,
  config: ClientConfig = {},
): Record<string, unknown> => {
  const missing = collectMissing(tree, config);
  if (missing.size > 0) {
    const gaps = [...missing].map(
      ([key, endpoints]) => `"${key}" (required by ${endpoints.join(", ")})`,
    );
    throw new Error(
      `openapi-press: client config is missing ${gaps.join("; ")}.`,
    );
  }
  return bindTree(tree, makeRuntime(config), config);
};
