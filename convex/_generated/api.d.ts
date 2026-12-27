/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as adminAuth from "../adminAuth.js";
import type * as agent from "../agent.js";
import type * as analytics from "../analytics.js";
import type * as authGuards from "../authGuards.js";
import type * as chat from "../chat.js";
import type * as payments from "../payments.js";
import type * as plans from "../plans.js";
import type * as snapshots from "../snapshots.js";
import type * as user from "../user.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

/**
 * A utility for referencing Convex functions in your app's API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  adminAuth: typeof adminAuth;
  agent: typeof agent;
  analytics: typeof analytics;
  authGuards: typeof authGuards;
  chat: typeof chat;
  payments: typeof payments;
  plans: typeof plans;
  snapshots: typeof snapshots;
  user: typeof user;
}>;
declare const fullApiWithMounts: typeof fullApi;

export declare const api: FilterApi<
  typeof fullApiWithMounts,
  FunctionReference<any, "public">
>;
export declare const internal: FilterApi<
  typeof fullApiWithMounts,
  FunctionReference<any, "internal">
>;

export declare const components: {};
