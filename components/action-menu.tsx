import { useEffect, useRef, type ReactNode, type Ref } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  type HostInstance,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { C, Icon, T, type IconName } from "@/components/circles-ui";
import { ScrimFill } from "./scrim-fill";
import { SPACE } from "../lib/ui-scales";
import { t } from "../lib/i18n";

/** One choice in an {@link ActionMenu}. */
export type ActionMenuItem = {
  key: string;
  label: string;
  icon: IconName;
  accessibilityLabel?: string;
  /** Destructive choices (Block, Delete) use the warning colour and sit last. */
  destructive?: boolean;
  disabled?: boolean;
  /**
   * Keep the menu open and let the caller swap in a follow-up panel (for example the report
   * reasons). Otherwise the menu closes first and the action runs once it has gone, so a native
   * confirmation alert is never presented over a dismissing sheet.
   */
  keepOpen?: boolean;
  onSelect: () => void;
};

/** Native sheets need to finish dismissing before an Alert can be presented over the screen. */
const NATIVE_DISMISS_MS = 320;

type FocusableNode = { focus?: () => void };
type DomNode = {
  querySelectorAll?: (selector: string) => ArrayLike<FocusableNode>;
  ownerDocument?: { activeElement: unknown };
};

function menuItems(node: unknown): FocusableNode[] {
  const dom = node as DomNode | null;
  if (!dom?.querySelectorAll) return [];
  return Array.from(
    dom.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])'),
  );
}

/**
 * Small, quiet "more" (⋯) trigger. Visually 20pt but always a 44pt hit area. It announces that it
 * opens a menu and whether that menu is open, and can be focused from the keyboard on the web.
 */
export function MoreButton({
  label,
  onPress,
  expanded,
  buttonRef,
  onFocus,
  onBlur,
  visible = true,
  horizontal = true,
  color = C.muted,
  style,
  testID,
}: {
  label: string;
  onPress: () => void;
  expanded: boolean;
  buttonRef?: Ref<HostInstance>;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Web only: hidden until the surrounding message is hovered or focused, but still focusable. */
  visible?: boolean;
  horizontal?: boolean;
  color?: string;
  style?: ViewStyle;
  testID?: string;
}) {
  return (
    <Pressable
      ref={buttonRef}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded }}
      aria-expanded={expanded}
      aria-haspopup="menu"
      onPress={onPress}
      onFocus={onFocus}
      onBlur={onBlur}
      hitSlop={10}
      style={({
        pressed,
        focused,
      }: {
        pressed: boolean;
        focused?: boolean;
      }) => [
        {
          width: 28,
          height: 28,
          borderRadius: 14,
          alignItems: "center",
          justifyContent: "center",
          opacity: visible || expanded || focused ? (pressed ? 0.5 : 1) : 0,
          backgroundColor: pressed ? C.sage : "transparent",
        },
        style,
      ]}
    >
      <Icon
        name={horizontal ? "ellipsis-horizontal" : "ellipsis-vertical"}
        size={20}
        color={color}
      />
    </Pressable>
  );
}

/**
 * Accessible action menu: a bottom sheet on phones, a small centred card on wide screens.
 * On the web it is a role="menu" with role="menuitem" choices, arrow keys move between them,
 * Escape closes it and focus returns to the trigger. On native it is a modal sheet that the
 * Android back button and a tap outside both dismiss.
 */
export function ActionMenu({
  visible,
  onClose,
  title,
  items,
  triggerRef,
  children,
  testID,
}: {
  visible: boolean;
  onClose: () => void;
  /** Announced name of the menu, for example "Actions for Ada Moreno". */
  title: string;
  items: ActionMenuItem[];
  triggerRef?: { current: HostInstance | null };
  /** A follow-up panel (such as report reasons) shown instead of the items. */
  children?: ReactNode;
  testID?: string;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 600;
  const menuRef = useRef<HostInstance | null>(null);
  const wasVisible = useRef(false);
  const showingPanel = children != null;

  // Web: move focus into the menu when it opens (or when a follow-up panel replaces the items)
  // and back to the trigger when it closes.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    if (visible) {
      wasVisible.current = true;
      const timer = setTimeout(() => {
        const node = menuRef.current as unknown as DomNode | null;
        const first = showingPanel
          ? (node?.querySelectorAll?.('[role="button"]')?.[0] ?? null)
          : (menuItems(node)[0] ?? null);
        first?.focus?.();
      }, 0);
      return () => clearTimeout(timer);
    }
    if (wasVisible.current) {
      wasVisible.current = false;
      (triggerRef?.current as unknown as FocusableNode | null)?.focus?.();
    }
  }, [visible, showingPanel, triggerRef]);

  function select(item: ActionMenuItem) {
    if (item.disabled) return;
    if (item.keepOpen) {
      item.onSelect();
      return;
    }
    onClose();
    setTimeout(item.onSelect, Platform.OS === "web" ? 0 : NATIVE_DISMISS_MS);
  }

  function onKeyDown(event: {
    key: string;
    currentTarget: unknown;
    preventDefault: () => void;
  }) {
    if (showingPanel) return;
    const list = menuItems(event.currentTarget);
    if (!list.length) return;
    const active = (event.currentTarget as DomNode).ownerDocument
      ?.activeElement;
    const index = list.findIndex((item) => item === active);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = (index + 1) % list.length;
    else if (event.key === "ArrowUp")
      next = (index - 1 + list.length) % list.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = list.length - 1;
    if (next === null) return;
    event.preventDefault();
    list[next]?.focus?.();
  }

  const webKeyProps =
    Platform.OS === "web" ? ({ onKeyDown } as Record<string, unknown>) : {};

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={{
          flex: 1,
          justifyContent: compact ? "flex-end" : "center",
          alignItems: "center",
          paddingHorizontal: compact ? 0 : SPACE[24],
        }}
      >
        <ScrimFill />
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          tabIndex={-1}
          onPress={onClose}
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
        />
        <View
          ref={menuRef}
          testID={testID}
          accessibilityViewIsModal
          accessibilityLabel={title}
          role={showingPanel ? undefined : "menu"}
          aria-label={title}
          {...webKeyProps}
          style={{
            width: "100%",
            maxWidth: compact ? undefined : 360,
            maxHeight: "90%",
            backgroundColor: C.paper,
            borderRadius: 20,
            borderBottomLeftRadius: compact ? 0 : 20,
            borderBottomRightRadius: compact ? 0 : 20,
            overflow: "hidden",
            zIndex: 1,
          }}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={{ flexShrink: 1 }}
            contentContainerStyle={{
              paddingTop: SPACE[16],
              paddingHorizontal: showingPanel ? SPACE[20] : SPACE[8],
              paddingBottom: compact
                ? Math.max(SPACE[16], insets.bottom + SPACE[8])
                : SPACE[12],
              gap: showingPanel ? SPACE[8] : 0,
            }}
          >
            <T
              variant="meta"
              numberOfLines={1}
              style={{
                color: C.muted,
                paddingHorizontal: showingPanel ? 0 : SPACE[12],
                paddingBottom: SPACE[8],
              }}
            >
              {title}
            </T>
            {showingPanel
              ? children
              : [
                  ...items.map((item) => ({ ...item, cancel: false })),
                  {
                    key: "cancel",
                    label: t("common.cancel"),
                    icon: "close" as IconName,
                    onSelect: () => undefined,
                    cancel: true,
                    destructive: false,
                    disabled: false,
                    accessibilityLabel: undefined,
                    keepOpen: false,
                  },
                ].map((item) => [
                  item.cancel ? (
                    <View
                      key="cancel-divider"
                      importantForAccessibility="no"
                      style={{
                        height: 1,
                        backgroundColor: C.border,
                        marginHorizontal: SPACE[12],
                        marginTop: SPACE[8],
                      }}
                    />
                  ) : null,
                  <Pressable
                    key={item.key}
                    role="menuitem"
                    accessibilityRole="menuitem"
                    accessibilityLabel={item.accessibilityLabel ?? item.label}
                    accessibilityState={{ disabled: !!item.disabled }}
                    aria-disabled={item.disabled || undefined}
                    disabled={item.disabled}
                    onPress={() => (item.cancel ? onClose() : select(item))}
                    style={({ pressed }) => ({
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: SPACE[12],
                      paddingHorizontal: SPACE[12],
                      borderRadius: 12,
                      marginTop: item.cancel ? SPACE[4] : 0,
                      backgroundColor: pressed ? C.sage : "transparent",
                      opacity: item.disabled ? 0.5 : 1,
                    })}
                  >
                    <Icon
                      name={item.icon}
                      size={20}
                      color={item.destructive ? C.action : C.secondary}
                    />
                    <T
                      variant="bodyStrong"
                      style={{
                        color: item.destructive
                          ? C.action
                          : item.cancel
                            ? C.muted
                            : C.ink,
                        flexShrink: 1,
                      }}
                    >
                      {item.label}
                    </T>
                  </Pressable>,
                ])}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
