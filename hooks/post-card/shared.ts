import { Platform } from "react-native";
import type { Post } from "@/shared/social";
import type { TextStyle } from "react-native";

export const identityTextStyle: TextStyle = {
  minWidth: 0,
  maxWidth: "100%",
  ...(Platform.OS === "web" ? ({ overflowWrap: "anywhere" } as TextStyle) : {}),
};

export type ScopedInteractionOptimism = {
  scope: string;
  source: Post;
  value: boolean;
};

export type ActivePostSource = {
  scope: string;
  post: Post;
};

export type PostCardProps = {
  post: Post;
  actionsAvailable?: boolean;
  embedded?: boolean;
};
