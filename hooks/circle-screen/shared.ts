import { type Batch3AccountResourceOperation } from "@/lib/batch3-account-resource-scope";

export type MembershipError = { scope: string; message: string };

export type CircleManageOutcome = {
  operation: Batch3AccountResourceOperation;
  message: string;
  tone: "success" | "error";
};
