import { z } from "zod";

/**
 * tRPC infinite queries add a `direction` key to every page request.
 * Strict list inputs must accept it, or every page is rejected with
 * "Unrecognized key: direction" before the procedure runs.
 */
export const infiniteQueryDirection = z
  .enum(["forward", "backward"])
  .optional();
