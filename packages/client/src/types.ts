/**
 * The client layer's contract: two-tier configuration ({@link ClientConfig}
 * applies to every call a client makes; {@link CallConfig} rides on an
 * individual call and overrides it), observability hooks, and the
 * call-signature composition that turns spec descriptors into typed
 * {@link Call}s. Behavior — retry, timeouts, and whatever else — is not
 * configured here: endpoints are instrumented through `.with`, on the
 * descriptor by the SDK author ({@link PressOp}) or on the bound call by
 * whoever uses it. What an author's wrappers need from the consumer becomes
 * part of the config the client's factory demands ({@link Press}).
 */

import type {
  AnyWrapper,
  Call,
  CircuitState,
  Requirements,
  Wrapper,
} from "@openapi-press/call";
import type { PressError } from "@openapi-press/error";
import type {
  OpData,
  OpDescriptor,
  BodyMediaType,
  OpOptions,
  Operation,
  PathArgs,
  PathParamNames,
  PathParamObject,
  PathsWithMethod,
} from "@openapi-press/spec";
import type {
  HttpMethod,
  MediaType,
  RequiredKeysOf,
} from "openapi-typescript-helpers";

/** Structured logger. All fields are optional metadata bags. */
export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface RequestHookContext {
  method: string;
  /** OpenAPI schema path with `{param}` placeholders. */
  path: string;
  request: Request;
}

export interface ResponseHookContext extends RequestHookContext {
  response: Response;
}

export interface ErrorHookContext {
  method: string;
  path: string;
  error: PressError;
}

/**
 * Observability hooks. They observe the request lifecycle; they do not mutate
 * it. All three fire per transport attempt with the real Request/Response —
 * retry, when an endpoint carries it, composes above this layer.
 */
export interface Hooks {
  onRequest?(ctx: RequestHookContext): void | Promise<void>;
  onResponse?(ctx: ResponseHookContext): void | Promise<void>;
  onError?(ctx: ErrorHookContext): void | Promise<void>;
}

/** Client-wide configuration, closed over by every bound method. */
export interface ClientConfig {
  /** Root URL prefixed to every request path. Defaults to "" (same-origin, relative). */
  baseUrl?: string;
  /** Custom fetch implementation. Defaults to `globalThis.fetch`. */
  fetch?: typeof globalThis.fetch;
  /** Headers merged into every request. */
  headers?: HeadersInit;
  /** Structured logger. Defaults to a no-op. */
  logger?: Logger;
  /**
   * Maps a PressError to the value that should actually be thrown (a rethrow
   * hook). Return a replacement error to throw it; return `undefined` to throw
   * the original PressError; throw from within to raise your own.
   */
  mapError?: (error: PressError) => unknown;
  /** Observability hooks. */
  hooks?: Hooks;
  /**
   * Where this client's circuit breakers keep their state. Left out, each
   * `withCircuitBreaker` instance keeps its own, shared by every client it is
   * bound into. Supplied, the client's breakers count here instead: pass a
   * fresh `circuitState()` to stand apart, or one state to several clients to
   * have them trip together.
   */
  circuit?: CircuitState;
}

/** Per-call configuration, merged over {@link ClientConfig} (the call wins). */
export interface CallConfig {
  /** Abort signal for this call. */
  signal?: AbortSignal;
  /** Additional headers for this call, merged over the client headers. */
  headers?: HeadersInit;
}

/**
 * Everything a call accepts in its trailing options argument: the input the
 * spec admits (query, body) plus per-call configuration. `C` is the body's
 * media type, when the descriptor declared one.
 */
export type CallOptions<Op, C extends MediaType = MediaType> = OpOptions<
  Op,
  C
> &
  CallConfig;

/**
 * The trailing options as a (possibly optional) argument tuple. It is required
 * only when the operation has a required body or required query; otherwise the
 * caller may omit it entirely.
 */
export type OptionsArg<Op, C extends MediaType = MediaType> =
  RequiredKeysOf<CallOptions<Op, C>> extends never
    ? [options?: CallOptions<Op, C>]
    : [options: CallOptions<Op, C>];

/**
 * The instrumented callable a descriptor becomes: positional path params
 * derived from the path template, then a trailing options object, returning
 * the success payload directly (errors are thrown from the `@openapi-press/error`
 * hierarchy). As a {@link Call}, it carries `.with` for wrapping.
 */
export type BoundMethod<
  Paths,
  M extends HttpMethod,
  P extends string,
  C extends MediaType = MediaType,
> =
  Operation<Paths, M, P> extends infer Op
    ? Call<
        [
          ...PathArgs<PathParamNames<P>, PathParamObject<Op>>,
          ...OptionsArg<Op, C>,
        ],
        OpData<Op>
      >
    : never;

/**
 * Recursively maps a namespace tree of descriptors to a tree of bound
 * methods, preserving the nesting. Leaves (descriptors) become callable;
 * branches recurse.
 */
export type Bound<Paths, T> =
  T extends OpDescriptor<infer M, infer P, infer C>
    ? BoundMethod<Paths, M, P, C>
    : { [K in keyof T]: Bound<Paths, T[K]> };

/** A bound method's runtime signature: positional path args then options. */
export type BoundFn = (...args: unknown[]) => Promise<unknown>;

/** Runtime handle binding descriptors to live calls. */
export interface Runtime {
  /** `contentType` is the media type the body is encoded as; JSON if omitted. */
  method(method: string, path: string, contentType?: string): BoundFn;
}

/**
 * A descriptor that carries instrumentation. `.with(...wrappers)` derives a
 * new descriptor with the wrappers applied, by the same rules as a call's
 * `.with`: listed wrappers apply outside-in, and a later `.with` wraps outside
 * an earlier one. Whatever is declared here is bound into every client built
 * from the descriptor, inside anything a consumer adds afterwards.
 *
 * `Req` accumulates what the wrappers require of the client's config; `C` is
 * the request body's media type, when the descriptor declares one.
 */
export interface PressOp<
  M extends HttpMethod = HttpMethod,
  P extends string = string,
  Req extends object = object,
  C extends MediaType = MediaType,
> extends OpDescriptor<M, P, C> {
  /** The declared wrappers, outermost first. */
  readonly wrappers: readonly Wrapper<Req>[];
  with<W extends AnyWrapper[]>(
    ...wrappers: W
  ): PressOp<M, P, Req & Requirements<W>, C>;
}

/** Collapses a union into the intersection of its members; `object` if empty. */
type Intersect<U> = (U extends unknown ? (member: U) => void : never) extends (
  member: infer I,
) => void
  ? I extends object
    ? I
    : object
  : object;

/**
 * Everything a namespace tree's descriptors require of the client's config
 * between them. Plain descriptors require nothing.
 */
export type TreeRequirements<T> = T extends {
  readonly wrappers: readonly Wrapper<infer Req>[];
}
  ? Req
  : T extends OpDescriptor
    ? object
    : T extends object
      ? Intersect<{ [K in keyof T]: TreeRequirements<T[K]> }[keyof T]>
      : object;

/** The config a client with requirements `Req` is built from. */
export type PressConfig<Req extends object = object> = object extends Req
  ? ClientConfig
  : ClientConfig & Req;

/**
 * The config argument as a tuple: omittable while nothing is required,
 * mandatory once anything is.
 */
export type ConfigArg<Req extends object = object> =
  RequiredKeysOf<Req> extends never
    ? [config?: PressConfig<Req>]
    : [config: PressConfig<Req>];

/** The spec-bound client builder produced by {@link defineClient}. */
export interface ClientBuilder<Paths extends object> {
  build<Tree extends object>(
    tree: Tree,
    ...config: ConfigArg<TreeRequirements<Tree>>
  ): Bound<Paths, Tree>;
}

/**
 * A client factory: minimal config in, usable client out. The unit an SDK
 * author exports and an integration consumes — the integration supplies the
 * environment-appropriate config; the factory owns everything else.
 *
 * `Req` is what the SDK's instrumentation requires of that config. A factory
 * with requirements cannot be called without them: the argument stops being
 * optional and each required key must be present.
 */
export type Press<T, Req extends object = object> = (
  ...config: ConfigArg<Req>
) => T;

/**
 * The config a {@link Press} is called with, requirements included:
 *
 *     export type SdkConfig = ConfigOf<typeof createSdk>;
 */
export type ConfigOf<P extends (...config: never[]) => unknown> = NonNullable<
  Parameters<P>[0]
>;

/** The client a {@link Press} makes. */
export type ClientOf<P extends (...config: never[]) => unknown> = ReturnType<P>;

/** The spec-bound authoring kit produced by {@link definePress}. */
export interface PressBuilder<Paths extends object> {
  /** Spec-checked descriptor factory; the descriptor takes wrappers via `.with`. */
  op<M extends HttpMethod, P extends PathsWithMethod<Paths, M> & string>(
    method: M,
    path: P,
  ): PressOp<M, P>;
  /** Declares the request body's media type: one the operation lists. */
  op<
    M extends HttpMethod,
    P extends PathsWithMethod<Paths, M> & string,
    C extends BodyMediaType<Operation<Paths, M, P>>,
  >(
    method: M,
    path: P,
    contentType: C,
  ): PressOp<M, P, object, C>;
  /** Captures a namespace tree into a {@link Press}. */
  client<Tree extends object>(
    tree: Tree,
  ): Press<Bound<Paths, Tree>, TreeRequirements<Tree>>;
}
