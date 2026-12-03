import type { ReactElement, ReactNode } from "react";
import * as RN from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { getLocale } from "../lib/i18n";

export type VirtualListProps<T> = {
  data: readonly T[];
  keyExtractor: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactElement | null;
  initialNumToRender?: number;
  maxToRenderPerBatch?: number;
  windowSize?: number;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  itemSeparatorHeight?: number;
};

/**
 * Windowed virtualised list for Feeds, Discover, and Comments.
 *
 * Uses React Native's `FlatList` with bounded initial render and batching on real runtimes
 * (`scrollEnabled={false}` when embedded inside `AppShell`'s scroll container), and falls back to
 * a plain `View` map when lightweight unit-test mocks omit `FlatList`.
 */
export function VirtualList<T>({
  data,
  keyExtractor,
  renderItem,
  initialNumToRender = 8,
  maxToRenderPerBatch = 8,
  windowSize = 5,
  style,
  contentContainerStyle,
  itemSeparatorHeight = 0,
}: VirtualListProps<T>): ReactElement {
  // FlatList cells only re-render when data or extraData change. The screen that
  // owns this list re-renders on a language change (useLocale), so passing the
  // active locale as extraData updates translated rows in place.
  const locale = getLocale();
  let FlatListComponent:
    ((props: Record<string, unknown>) => ReactElement) | undefined;
  try {
    if ("FlatList" in RN) {
      FlatListComponent = (
        RN as unknown as {
          FlatList?: (props: Record<string, unknown>) => ReactElement;
        }
      ).FlatList;
    }
  } catch {
    FlatListComponent = undefined;
  }

  if (typeof FlatListComponent === "function") {
    return (
      <FlatListComponent
        data={data}
        extraData={locale}
        keyExtractor={keyExtractor}
        renderItem={({ item, index }: { item: T; index: number }) =>
          renderItem(item, index)
        }
        scrollEnabled={false}
        initialNumToRender={initialNumToRender}
        maxToRenderPerBatch={maxToRenderPerBatch}
        windowSize={windowSize}
        removeClippedSubviews={RN.Platform?.OS !== "web"}
        style={style}
        contentContainerStyle={contentContainerStyle}
        ItemSeparatorComponent={
          itemSeparatorHeight > 0
            ? () => <RN.View style={{ height: itemSeparatorHeight }} />
            : undefined
        }
      />
    );
  }

  const children: ReactNode[] = data.map((item, index) =>
    renderItem(item, index),
  );
  return <RN.View style={contentContainerStyle ?? style}>{children}</RN.View>;
}
