/** Circle input validation, independent of database access and mutation orchestration. */
import {
  CIRCLE_HOME_ID_MAX,
  CIRCLE_HOME_RULE_MAX,
  CIRCLE_HOME_RULES_MAX,
  CIRCLE_HOME_WELCOME_MAX,
  circleHomeRuleKey,
  circleHomeTextLength,
  type CircleHomePinInput,
  type CircleHomeTextInput,
} from "../shared/circle-home";
import { apiError } from "./api-error";

export function normalizeCircleHomeId(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > CIRCLE_HOME_ID_MAX
  ) {
    apiError("BAD_REQUEST", "Invalid circle home identifier");
  }
  return value;
}

export function normalizeCircleHomeTextInput(
  input: CircleHomeTextInput,
): CircleHomeTextInput {
  const circleId = normalizeCircleHomeId(input.circleId);
  if (typeof input.welcomeMessage !== "string") {
    apiError("BAD_REQUEST", "Welcome message must be plain text");
  }
  const welcomeMessage = input.welcomeMessage.trim();
  if (circleHomeTextLength(welcomeMessage) > CIRCLE_HOME_WELCOME_MAX) {
    apiError("BAD_REQUEST", "Welcome message is too long");
  }
  if (
    !Array.isArray(input.rules) ||
    input.rules.length > CIRCLE_HOME_RULES_MAX
  ) {
    apiError("BAD_REQUEST", "Too many circle rules");
  }

  const seenRules = new Set<string>();
  const rules = input.rules.map((rule) => {
    if (typeof rule !== "string") {
      apiError("BAD_REQUEST", "Circle rules must be plain text");
    }
    if (/[\r\n]/.test(rule)) {
      apiError("BAD_REQUEST", "Circle rules must be single-line");
    }
    const normalized = rule.trim();
    if (
      !normalized ||
      circleHomeTextLength(normalized) > CIRCLE_HOME_RULE_MAX
    ) {
      apiError("BAD_REQUEST", "Circle rule is blank or too long");
    }
    const duplicateKey = circleHomeRuleKey(normalized);
    if (seenRules.has(duplicateKey)) {
      apiError("BAD_REQUEST", "Circle rules must be unique");
    }
    seenRules.add(duplicateKey);
    return normalized;
  });

  return { circleId, welcomeMessage, rules };
}

export function normalizeCircleHomePinInput(
  input: CircleHomePinInput,
): CircleHomePinInput {
  const circleId = normalizeCircleHomeId(input.circleId);
  if (input.postId === null) return { circleId, postId: null };
  return { circleId, postId: normalizeCircleHomeId(input.postId) };
}

const CIRCLE_COVER_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export function isCircleCoverImageMime(mimeType: string): boolean {
  return CIRCLE_COVER_IMAGE_MIME_TYPES.has(mimeType);
}
