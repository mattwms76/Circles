import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import {
  isExpoPushToken,
  registerDevicePushToken,
  unregisterDevicePushToken,
} from "./push-notifications";
import { apiError, assertViewerScope } from "./api-error";
import { consumeRateLimit } from "./rate-limit";

const registerInput = z
  .object({
    token: z.string().max(255),
    platform: z.enum(["ios", "android"]),
    locale: z.enum(["en", "es"]).default("en"),
    viewerScope: z.number().int().positive().optional(),
    previousUserId: z.number().int().positive().nullable().optional(),
    installationSecret: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();

const unregisterInput = z
  .object({
    token: z.string().max(255),
    installationSecret: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();

export const pushRouter = router({
  register: protectedProcedure
    .input(registerInput)
    .mutation(async ({ ctx, input }) => {
      if (input.viewerScope !== undefined)
        assertViewerScope(ctx.user.id, input.viewerScope);
      if (!isExpoPushToken(input.token)) {
        apiError("BAD_REQUEST", "Invalid Expo push token");
      }
      // Token writes are cheap but unbounded per person without a limit; keep
      // the table from being flooded by one account.
      const budget = await consumeRateLimit({
        scope: "push-register",
        key: String(ctx.user.id),
        limit: 60,
        windowMs: 60 * 60 * 1000,
      });
      if (!budget.allowed) {
        apiError(
          "TOO_MANY_REQUESTS",
          "Too many registrations. Try again later.",
        );
      }
      return registerDevicePushToken(ctx.user.id, input);
    }),
  unregister: protectedProcedure
    .input(unregisterInput)
    .mutation(({ ctx, input }) =>
      unregisterDevicePushToken(
        ctx.user.id,
        input.token,
        input.installationSecret,
      ),
    ),
});
