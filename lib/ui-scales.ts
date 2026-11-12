import type { TextStyle } from "react-native";
export const TYPE = {
  display: {
    fontSize: 32,
    lineHeight: 44,
    fontWeight: "800",
    letterSpacing: -1.2,
  },
  title: {
    fontSize: 24,
    lineHeight: 33,
    fontWeight: "800",
    letterSpacing: -0.6,
  },
  sectionTitle: { fontSize: 20, lineHeight: 28, fontWeight: "700" },
  cardTitle: { fontSize: 18, lineHeight: 25, fontWeight: "700" },
  body: { fontSize: 14, lineHeight: 21, fontWeight: "400" },
  bodyStrong: { fontSize: 14, lineHeight: 21, fontWeight: "700" },
  label: { fontSize: 14, lineHeight: 21, fontWeight: "600" },
  meta: { fontSize: 12, lineHeight: 18, fontWeight: "400" },
  caption: { fontSize: 12, lineHeight: 18, fontWeight: "400" },
  eyebrow: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: "700",
    letterSpacing: 1.1,
  },
  formHelper: { fontSize: 12, lineHeight: 18, fontWeight: "400" },
  badge: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
} as const satisfies Record<string, TextStyle>;
export type TypeRole = keyof typeof TYPE;
export const SPACE = {
  2: 2,
  4: 4,
  6: 6,
  8: 8,
  10: 10,
  12: 12,
  14: 14,
  16: 16,
  20: 20,
  24: 24,
  32: 32,
} as const;
export function textMetrics(fontSize = 14, lineHeight?: number) {
  const size = Math.max(12, fontSize);
  return {
    fontSize: size,
    lineHeight: Math.max(
      lineHeight ?? Math.round(size * (size <= 16 ? 1.5 : 1.375)),
      Math.ceil(size * 1.35),
    ),
  };
}
