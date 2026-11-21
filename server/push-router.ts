import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import {
  isExpoPushToken,
  registerDevicePushToken,
  unregisterDevicePushToken,
} from "./push-notifications";
import { apiError } from "./api-error";

const registerInput = z
  .object({
    token: z.string().max(255),
    platform: z.enum(["ios", "android"]),
  })
  .strict();

const unregisterInput = z.object({ token: z.string().max(255) }).strict();

export const pushRouter = router({
  register: protectedProcedure
    .input(registerInput)
    .mutation(({ ctx, input }) => {
      if (!isExpoPushToken(input.token)) {
        apiError("BAD_REQUEST", "Invalid Expo push token");
      }
      return registerDevicePushToken(ctx.user.id, input);
    }),
  unregister: protectedProcedure
    .input(unregisterInput)
    .mutation(({ ctx, input }) =>
      unregisterDevicePushToken(ctx.user.id, input.token),
    ),
});
