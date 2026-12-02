import { describe, expect, it } from "vitest";
import {
  pruneFollowOverlayAgainstPeople,
  type ScopedFollowValues,
} from "../lib/follow-overlay";

const scope = "user-7:discover";

describe("follow overlay pruning", () => {
  it("keeps a null overlay null", () => {
    expect(pruneFollowOverlayAgainstPeople(null, [])).toBeNull();
  });

  it("drops overlay entries that now agree with fresh server rows", () => {
    // The person was followed from their profile page; the refetched Discover
    // row now says isFollowing: true, so the overlay entry is redundant shadow.
    const overlay: ScopedFollowValues = { scope, values: { 12: true } };
    const rows = [
      { id: 12, isFollowing: true },
      { id: 13, isFollowing: false },
    ];
    expect(pruneFollowOverlayAgainstPeople(overlay, rows)).toBeNull();
  });

  it("keeps confirmed pruning after a later refetch changes the server state", () => {
    const overlay: ScopedFollowValues = { scope, values: { 12: true } };
    const afterFollow = pruneFollowOverlayAgainstPeople(overlay, [
      { id: 12, isFollowing: true },
    ]);
    expect(afterFollow).toBeNull();
    expect(
      pruneFollowOverlayAgainstPeople(afterFollow, [
        { id: 12, isFollowing: false },
      ]),
    ).toBeNull();
  });

  it("keeps entries that disagree with the fresh row", () => {
    // The row may predate the just-applied mutation, so the overlay stays.
    const overlay: ScopedFollowValues = { scope, values: { 12: true } };
    const rows = [{ id: 12, isFollowing: false }];
    expect(pruneFollowOverlayAgainstPeople(overlay, rows)).toEqual({
      scope,
      values: { 12: true },
    });
  });

  it("keeps entries for people absent from the fresh page", () => {
    const overlay: ScopedFollowValues = { scope, values: { 12: true } };
    const rows = [{ id: 13, isFollowing: false }];
    expect(pruneFollowOverlayAgainstPeople(overlay, rows)).toEqual({
      scope,
      values: { 12: true },
    });
  });

  it("prunes only the entries that agree, keeping the rest", () => {
    const overlay: ScopedFollowValues = {
      scope,
      values: { 12: true, 14: false },
    };
    const rows = [
      { id: 12, isFollowing: true },
      { id: 14, isFollowing: true },
    ];
    expect(pruneFollowOverlayAgainstPeople(overlay, rows)).toEqual({
      scope,
      values: { 14: false },
    });
  });
});
