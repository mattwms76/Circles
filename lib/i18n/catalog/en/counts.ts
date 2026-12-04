/**
 * Counted nouns used through lib/count-copy (countNoun / countLabel). Each noun
 * has a bare form (`<noun>Noun`, shown beside a separately formatted number)
 * and a counted label (`<noun>`). Plural forms are chosen with Intl.PluralRules.
 */
export const counts = {
  circle: { one: "{count} circle", other: "{count} circles" },
  circlePartial: { one: "{count}+ circle", other: "{count}+ circles" },
  circleNoun: { one: "circle", other: "circles" },
  follower: { one: "{count} follower", other: "{count} followers" },
  followerNoun: { one: "follower", other: "followers" },
  member: { one: "{count} member", other: "{count} members" },
  memberNoun: { one: "member", other: "members" },
  moment: { one: "{count} moment", other: "{count} moments" },
  momentNoun: { one: "moment", other: "moments" },
} as const;
