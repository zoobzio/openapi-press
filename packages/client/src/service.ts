/**
 * The typed front doors. `defineClient<paths>()` yields a `build` that turns
 * a namespace tree of descriptors into a live client. `definePress<paths>()`
 * is the full authoring kit: `op` for descriptors and `client` to capture a
 * tree into a {@link Press} — the config-accepting client factory that is the
 * unit integrations consume.
 */

import { makeOp } from "@openapi-press/spec";
import type { HttpMethod, MediaType } from "@openapi-press/spec";

import { makeClient, makePressOp } from "./factory";
import type { Bound, ClientBuilder, ClientConfig, PressBuilder } from "./types";

/** Binds a generated `paths` type and returns its client builder. */
export const defineClient = <Paths extends object>(): ClientBuilder<Paths> => ({
  build: (tree, ...[config]: [ClientConfig?]) =>
    makeClient(tree, config) as Bound<Paths, typeof tree>,
});

/** Binds a generated `paths` type and returns the SDK authoring kit. */
export const definePress = <Paths extends object>(): PressBuilder<Paths> => ({
  // The builder's signatures do the spec checking; this is the plain runtime.
  op: ((method: HttpMethod, path: string, contentType?: MediaType) =>
    makePressOp(
      makeOp(method, path, contentType),
    )) as PressBuilder<Paths>["op"],
  client:
    (tree) =>
    (...[config]: [ClientConfig?]) =>
      makeClient(tree, config) as Bound<Paths, typeof tree>,
});
