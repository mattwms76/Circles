import { t, type PlainMessageKey } from "./i18n";
import { INTERESTS, type InterestId } from "../shared/onboarding";

const keys = {
  lifestyle: "onboarding.interestLifestyle",
  outdoors: "onboarding.interestOutdoors",
  design: "onboarding.interestDesign",
  photography: "onboarding.interestPhotography",
  fitness: "onboarding.interestFitness",
  music: "onboarding.interestMusic",
  food: "onboarding.interestFood",
  travel: "onboarding.interestTravel",
  books: "onboarding.interestBooks",
  gaming: "onboarding.interestGaming",
  technology: "onboarding.interestTechnology",
  art: "onboarding.interestArt",
} as const satisfies Record<InterestId, PlainMessageKey>;

export function interestLabel(id: InterestId): string {
  return t(keys[id]);
}

/** Fixed recommendation helper uses authoritative matched IDs, not server English. */
export function interestRecommendationLabel(
  matched: readonly InterestId[],
): string {
  const labels = INTERESTS.filter((item) => matched.includes(item.id)).map(
    (item) => interestLabel(item.id),
  );
  return labels.length
    ? t("onboarding.interestRecommendation", {
        interests: labels.join(t("onboarding.interestJoiner")),
      })
    : t("onboarding.exploreRecommendation");
}
