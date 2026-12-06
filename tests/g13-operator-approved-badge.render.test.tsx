import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("react-native", () => ({ View: "View" }));
vi.mock("../components/circles-ui", () => ({
  T: "Text",
  C: { secondary: "#264", muted: "#555" },
}));
const { OperatorApprovedBadge, OPERATOR_APPROVED_BADGE_MEANING } =
  await import("../components/operator-approved-badge");

async function renderBadge(operatorVerified?: boolean) {
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(
      createElement(OperatorApprovedBadge, { operatorVerified }),
    );
  });
  if (!renderer) throw new Error("Badge did not render");
  return renderer;
}

describe("G13 public operator badge (synthetic React rendering, not device proof)", () => {
  it.each([false, undefined])(
    "does not render an uncertified %s badge",
    async (value) => {
      const renderer = await renderBadge(value);
      expect(renderer.toJSON()).toBeNull();
      await act(async () => renderer.unmount());
    },
  );

  it("renders a source true with explicit non-KYC/auth meaning and no button", async () => {
    const renderer = await renderBadge(true);
    const node = renderer.root.findByProps({
      testID: "operator-approved-badge",
    });
    expect(node.props.accessibilityLabel).toBe(OPERATOR_APPROVED_BADGE_MEANING);
    expect(node.props.accessibilityLabel).toContain("grants no privileges");
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("Operator-approved badge");
    expect(text).toContain(
      "Not identity (KYC), age, email, or authentication verification.",
    );
    expect(node.props.onPress).toBeUndefined();
    await act(async () =>
      renderer.update(
        createElement(OperatorApprovedBadge, { operatorVerified: false }),
      ),
    );
    expect(renderer.toJSON()).toBeNull();
    await act(async () => renderer.unmount());
  });
});
