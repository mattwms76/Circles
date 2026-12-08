import { SPACE } from "../lib/ui-scales";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { Image } from "@/components/media-image";
import { useRouter } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import {
  batch3AccountResourceScope,
  isPendingAccountResourceScope,
  createBatch3AccountResourceSingleFlight,
  isCurrentBatch3AccountResourceOperation,
  type Batch3AccountResourceOperation,
} from "@/lib/batch3-account-resource-scope";
import { invalidateCircleDirectories } from "@/lib/source-query-invalidation";
import type { Circle } from "@/shared/social";
import { Button, C, Icon, s, T } from "./circles-ui";
import { countLabel } from "../lib/count-copy";
import {
  DIRECTORY_WIDE_COVER_WIDTH,
  isDirectoryWideCard,
} from "../lib/directory-ui";
import { useCircleCardInstanceData } from "../hooks/server/use-circle-card-instance-data";
import { errorReasonMessage } from "../lib/error-reason";
import { t } from "../lib/i18n";
import { circleCategoryLabel, privacyLabel } from "../lib/i18n/labels";
import { inkOnBackground } from "../lib/ui-accessibility";

type JoinError = { scope: string; message: string };

export function CircleCard({ circle }: { circle: Circle }) {
  const { user } = useCircles();
  const circleScope = batch3AccountResourceScope(
    user?.id,
    `circle:${circle.id}`,
  );

  return (
    <CircleCardInstance
      key={circleScope ?? `guest:circle:${circle.id}`}
      circle={circle}
    />
  );
}

function CircleCardInstance({ circle }: { circle: Circle }) {
  const router = useRouter();
  // One deliberate glyph for a cover-less circle: the first letter of its name.
  const circleInitial = (circle.name.trim()[0] ?? "C").toUpperCase();
  const placeholderFill = circle.color || C.soft;
  const placeholderInk = inkOnBackground(placeholderFill);
  const { user, requireAuth, notify } = useCircles();
  const { utils, join } = useCircleCardInstanceData();
  const circleScope = batch3AccountResourceScope(
    user?.id,
    `circle:${circle.id}`,
  );
  const mountedScope = useRef<Batch3AccountResourceOperation | null>(null);
  const scopeGeneration = useRef(0);
  const joinFlight = useRef(createBatch3AccountResourceSingleFlight());
  const [pendingJoinScope, setPendingJoinScope] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<JoinError | null>(null);
  const [cardWidth, setCardWidth] = useState<number | null>(null);
  const directoryWide = isDirectoryWideCard(cardWidth);

  useEffect(() => {
    if (!circleScope) {
      mountedScope.current = null;
      return;
    }

    const operation = {
      scope: circleScope,
      generation: scopeGeneration.current + 1,
    };
    scopeGeneration.current = operation.generation;
    mountedScope.current = operation;

    return () => {
      if (
        isCurrentBatch3AccountResourceOperation(mountedScope.current, operation)
      ) {
        mountedScope.current = null;
      }
    };
  }, [circleScope]);

  const isCurrentCircleScope = (
    capturedScope: Batch3AccountResourceOperation,
  ) =>
    isCurrentBatch3AccountResourceOperation(
      mountedScope.current,
      capturedScope,
    );
  const isJoinPending = isPendingAccountResourceScope(
    pendingJoinScope,
    circleScope,
  );
  const requestJoin = () => {
    requireAuth(() => {
      const capturedScope = mountedScope.current;
      if (
        !capturedScope ||
        capturedScope.scope !== circleScope ||
        !joinFlight.current.start(capturedScope)
      ) {
        return;
      }
      setPendingJoinScope(capturedScope.scope);
      setJoinError((current) =>
        current?.scope === capturedScope.scope ? null : current,
      );
      join.mutate(
        { circleId: circle.id },
        {
          onSuccess: (result) => {
            joinFlight.current.finish(capturedScope);
            if (!isCurrentCircleScope(capturedScope)) return;
            setPendingJoinScope((current) =>
              current === capturedScope.scope ? null : current,
            );
            void invalidateCircleDirectories(utils);
            notify(
              result.role === "pending"
                ? t("circle.yourRequestIsWithTheCircle")
                : t("circle.youreInSayHelloToYour"),
              "success",
            );
          },
          onError: (error) => {
            joinFlight.current.finish(capturedScope);
            if (!isCurrentCircleScope(capturedScope)) return;
            const message = errorReasonMessage(
              error,
              circle.privacy === "private"
                ? t("circle.couldntRequestToJoinCheckYour", {
                    name: circle.name,
                  })
                : t("circle.couldntJoinCheckYourConnectionAnd", {
                    name: circle.name,
                  }),
            );
            setPendingJoinScope((current) =>
              current === capturedScope.scope ? null : current,
            );
            setJoinError({
              scope: capturedScope.scope,
              message,
            });
            notify(message, "error");
          },
        },
      );
    });
  };
  return (
    <View
      onLayout={(event) => setCardWidth(event.nativeEvent.layout.width)}
      style={[
        s.card,
        {
          overflow: "hidden",
          marginBottom: SPACE[20],
          flexDirection: directoryWide ? "row" : "column",
          alignItems: directoryWide ? "flex-start" : "stretch",
        },
      ]}
    >
      <Pressable
        onPress={() => router.push(`/circle/${circle.id}`)}
        // The title is the card's one named Open control. Keep the image tappable
        // for pointer users without adding a duplicate keyboard/screen-reader stop.
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={{
          width: directoryWide ? DIRECTORY_WIDE_COVER_WIDTH : "100%",
          flexShrink: 0,
        }}
      >
        {/*
          A circle without a cover used to render Image with an empty uri, which painted a bare
          grey rectangle that read as a broken image. Cover-less circles are legitimate, so show a
          deliberate placeholder instead: the circle's own colour, with its initial.
        */}
        {circle.image ? (
          <Image
            accessible={false}
            source={{ uri: circle.image }}
            style={{ width: "100%", aspectRatio: 16 / 9 }}
            contentFit="cover"
            unavailableLabel={t("common.photoUnavailable")}
            fallback={
              <View
                style={{
                  width: "100%",
                  aspectRatio: 16 / 9,
                  backgroundColor: placeholderFill,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <T
                  style={{
                    fontSize: 34,
                    fontWeight: "800",
                    color: placeholderInk,
                    opacity: 0.9,
                  }}
                >
                  {circleInitial}
                </T>
              </View>
            }
          />
        ) : (
          <View
            style={{
              width: "100%",
              aspectRatio: 16 / 9,
              backgroundColor: placeholderFill,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <T
              style={{
                fontSize: 34,
                fontWeight: "800",
                color: placeholderInk,
                opacity: 0.9,
              }}
            >
              {circleInitial}
            </T>
          </View>
        )}
        <View
          style={{
            position: "absolute",
            top: SPACE[12],
            left: SPACE[12],
            flexDirection: "row",
            gap: SPACE[6],
            alignItems: "center",
            borderRadius: 7,
            backgroundColor: "#FFFFFFE8",
            paddingHorizontal: SPACE[10],
            paddingVertical: SPACE[6],
            maxWidth: "78%",
          }}
        >
          <Icon
            name={
              circle.privacy === "private"
                ? "lock-closed-outline"
                : "ellipse-outline"
            }
            size={11}
            color={C.secondary}
          />
          <T
            numberOfLines={2}
            ellipsizeMode="tail"
            variant="meta"
            style={{
              flexShrink: 1,
              color: C.secondary,
              fontWeight: "600",
            }}
          >
            {circleCategoryLabel(circle.category)}
          </T>
        </View>
      </Pressable>
      <View
        style={{
          padding: SPACE[20],
          gap: SPACE[12],
          flex: directoryWide ? 1 : undefined,
          minWidth: 0,
        }}
      >
        <Pressable
          onPress={() => router.push(`/circle/${circle.id}`)}
          accessibilityRole="button"
          accessibilityLabel={t("common.open", { name: circle.name })}
          style={{
            width: "100%",
            minWidth: 0,
            justifyContent: "center",
            minHeight: 44,
          }}
        >
          <T variant="sectionTitle" style={{ width: "100%", minWidth: 0 }}>
            {circle.name}
          </T>
        </Pressable>
        <T variant="body" style={{ color: C.muted }} numberOfLines={2}>
          {circle.description}
        </T>
        <View
          style={[s.between, { alignItems: "center", marginTop: SPACE[6] }]}
        >
          <View
            style={[
              s.row,
              { flex: 1, minWidth: 0, gap: SPACE[6], paddingRight: SPACE[10] },
            ]}
          >
            <Icon name="people-outline" size={15} color={C.muted} />
            <T
              numberOfLines={2}
              variant="meta"
              style={{ flex: 1, color: C.muted }}
            >
              {countLabel(circle.memberCount, "member")} ·{" "}
              {privacyLabel(circle.privacy)}
            </T>
          </View>
          <Button
            title={
              circle.role === "pending"
                ? t("common.requested")
                : circle.joined
                  ? t("circle.yourCircle")
                  : t("common.joinCircle")
            }
            secondary={!!circle.joined || circle.role === "pending"}
            loading={isJoinPending}
            disabled={circle.role === "pending" || isJoinPending}
            onPress={() =>
              circle.joined
                ? router.push(`/circle/${circle.id}`)
                : requestJoin()
            }
            style={{
              paddingHorizontal: SPACE[12],
              borderRadius: 9,
            }}
          />
        </View>
        {joinError?.scope === circleScope && (
          <T
            accessibilityRole="alert"
            variant="meta"
            style={{ color: C.secondary }}
          >
            {t("circle.tryAgainWhenYoureReady", { message: joinError.message })}
          </T>
        )}
      </View>
    </View>
  );
}
