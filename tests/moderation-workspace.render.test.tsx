import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import {
  allText,
  byProp,
  byType,
  flush,
  press,
  renderTree,
  snapshotTree,
  type as typeText,
} from "./helpers/render-tree";

vi.mock("../components/safety-actions", () => ({
  confirmAction: vi.fn(async () => true),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ admitted: true, generation: 1 }),
    isGenerationAdmitted: (g: number) => g === 1,
  },
}));

// Behaviour characterisation of the moderation workspace: real hooks, mocked host components and
// data layer. They pin the queue, filters, case detail, the decision flow (note, keep, remove with
// web confirmation or native alert), failure feedback and the authority-loss lock, so
// ModerationWorkspace can be split into hooks and views unchanged.

const fixture = vi.hoisted(() => ({
  os: "web" as string,
  queuePages: undefined as unknown[] | undefined,
  queueError: null as unknown,
  queueFetching: false,
  queueFetched: true,
  hasNextPage: false,
  detail: undefined as unknown,
  detailError: null as unknown,
  detailFetching: false,
  detailFetched: true,
  listInputs: [] as unknown[],
  detailInputs: [] as unknown[],
  resolve: vi.fn(async (_input: unknown) => ({ ok: true })),
  decideAppeal: vi.fn(async (_input: unknown) => ({ ok: true })),
  refetchQueue: vi.fn(async () => ({ error: null as unknown })),
  refetchDetail: vi.fn(async () => ({ error: null as unknown })),
  fetchNextPage: vi.fn(),
  alert: vi.fn(),
  invalidateViews: vi.fn(async () => undefined),
  invalidateFeeds: vi.fn(async () => undefined),
  onBack: vi.fn(),
}));

vi.mock("react-native", () => ({
  Alert: { alert: (...args: unknown[]) => fixture.alert(...args) },
  Platform: {
    get OS() {
      return fixture.os;
    },
  },
  Pressable: "Pressable",
  StyleSheet: { create: (styles: unknown) => styles },
  TextInput: "TextInput",
  View: "View",
}));
vi.mock("@/components/post-card", () => ({ PostCard: "PostCard" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/circles-ui", () => ({
  ago: () => "1h ago",
  Button: "Button",
  Input: "Input",
  C: new Proxy({}, { get: () => "#000000" }),
  Empty: "Empty",
  Heading: "Heading",
  Icon: "Icon",
  Loading: "Loading",
  s: new Proxy({}, { get: () => ({}) }),
  T: "T",
}));
vi.mock("@/lib/source-query-invalidation", () => ({
  invalidateModerationViews: () => fixture.invalidateViews(),
  invalidatePostFeeds: () => fixture.invalidateFeeds(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({}),
    moderation: {
      list: {
        useInfiniteQuery: (input: unknown) => {
          fixture.listInputs.push(input);
          return {
            data: fixture.queuePages
              ? { pages: fixture.queuePages }
              : undefined,
            error: fixture.queueError,
            isError: !!fixture.queueError,
            isFetchedAfterMount: fixture.queueFetched,
            isFetching: fixture.queueFetching,
            hasNextPage: fixture.hasNextPage,
            isFetchingNextPage: false,
            dataUpdatedAt: 1,
            fetchNextPage: fixture.fetchNextPage,
            refetch: fixture.refetchQueue,
          };
        },
      },
      detail: {
        useQuery: (input: unknown, options: { enabled: boolean }) => {
          fixture.detailInputs.push(input);
          return {
            data: options.enabled ? fixture.detail : undefined,
            error: options.enabled ? fixture.detailError : null,
            isError: options.enabled && !!fixture.detailError,
            isFetchedAfterMount: fixture.detailFetched,
            isFetching: fixture.detailFetching,
            dataUpdatedAt: 1,
            refetch: fixture.refetchDetail,
          };
        },
      },
      resolve: {
        useMutation: () => ({ mutateAsync: fixture.resolve }),
      },
      decideAppeal: {
        useMutation: () => ({
          mutateAsync: fixture.decideAppeal,
          isPending: false,
        }),
      },
    },
  },
}));

const { ModerationWorkspace } =
  await import("../components/moderation-workspace");

type CaseOverrides = Partial<{
  id: number;
  status: string;
  reportCount: number;
  canResolve: boolean;
  blockedReason: string | null;
  appealStatus: "pending" | "upheld" | "overturned" | null;
}>;

const makeCase = (overrides: CaseOverrides = {}) => ({
  id: 5,
  circleId: 3,
  postId: 40,
  status: "open",
  reportCount: 2,
  createdAt: "2026-01-01T00:00:00.000Z",
  lastReportedAt: "2026-01-02T00:00:00.000Z",
  resolvedAt: null,
  canResolve: true,
  blockedReason: null,
  ...overrides,
});
const page = (items: unknown[], nextCursor: unknown = null) => ({
  circleId: 3,
  viewerScope: 9,
  items,
  nextCursor,
});
const makeDetail = (overrides: CaseOverrides = {}, extra = {}) => ({
  circleId: 3,
  viewerScope: 9,
  item: makeCase(overrides),
  post: {
    id: 40,
    author: { id: 21, name: "Bo Lane" },
    text: "A moment",
  },
  reasons: [
    { reason: "spam", count: 2, lastReportedAt: "2026-01-02T00:00:00.000Z" },
  ],
  history: [],
  appeal: null,
  ...extra,
});

const statusMessage = (renderer: Awaited<ReturnType<typeof mount>>) =>
  byProp(renderer, "testID", "moderation-resolution-status")[0]?.props
    .message as string | undefined;

async function mount() {
  return renderTree(
    createElement(ModerationWorkspace, {
      circleId: 3,
      viewerId: 9,
      onBack: fixture.onBack,
    }),
  );
}

async function openCase(renderer: Awaited<ReturnType<typeof mount>>, id = 5) {
  await press(
    byProp(renderer, "accessibilityLabel", `Open report case ${id}`)[0],
  );
}

beforeEach(() => {
  fixture.os = "web";
  fixture.queuePages = [page([makeCase()])];
  fixture.queueError = null;
  fixture.queueFetching = false;
  fixture.queueFetched = true;
  fixture.hasNextPage = false;
  fixture.detail = makeDetail();
  fixture.detailError = null;
  fixture.detailFetching = false;
  fixture.detailFetched = true;
  fixture.listInputs = [];
  fixture.detailInputs = [];
  for (const fn of [
    fixture.resolve,
    fixture.decideAppeal,
    fixture.refetchQueue,
    fixture.refetchDetail,
    fixture.fetchNextPage,
    fixture.alert,
    fixture.invalidateViews,
    fixture.invalidateFeeds,
    fixture.onBack,
  ]) {
    fn.mockClear();
  }
  fixture.resolve.mockImplementation(async () => ({ ok: true }));
  fixture.refetchQueue.mockImplementation(async () => ({ error: null }));
  fixture.refetchDetail.mockImplementation(async () => ({ error: null }));
});

describe("moderation workspace queue", () => {
  it("shows persisted pending-appeal indicators and changes to the bounded pending filter", async () => {
    fixture.queuePages = [
      page([
        makeCase({
          status: "removed",
          canResolve: false,
          appealStatus: "pending",
        }),
      ]),
    ];
    const renderer = await mount();
    expect(allText(renderer)).toContain("Pending appeal");
    await press(
      byProp(renderer, "accessibilityLabel", "Show pending appeals reports")[0],
    );
    expect(fixture.listInputs.at(-1)).toMatchObject({
      circleId: 3,
      viewerScope: 9,
      filter: "pending_appeals",
      limit: 20,
    });
  });
  it("opens an initial selected case through a matching protected detail read", async () => {
    const renderer = await renderTree(
      createElement(ModerationWorkspace, {
        circleId: 3,
        viewerId: 9,
        initialCaseId: 5,
        onBack: fixture.onBack,
      }),
    );
    expect(fixture.detailInputs.at(-1)).toEqual({
      circleId: 3,
      viewerScope: 9,
      caseId: 5,
    });
    expect(allText(renderer)).toContain("REPORT CASE");
  });
  it("lists the open reports with filter chips and a back control", async () => {
    fixture.queuePages = [
      page([makeCase(), makeCase({ id: 6, status: "kept", reportCount: 1 })]),
    ];
    const renderer = await mount();
    expect(allText(renderer)).toContain("CIRCLE CARE");
    expect(
      byProp(renderer, "accessibilityLabel", "Open report case 5"),
    ).toHaveLength(1);
    expect(
      byProp(renderer, "accessibilityLabel", "Open report case 6"),
    ).toHaveLength(1);
    expect(allText(renderer)).toContain("Kept — final");
    await press(byProp(renderer, "accessibilityLabel", "Back to circle")[0]);
    expect(fixture.onBack).toHaveBeenCalledTimes(1);
    expect(snapshotTree(renderer)).toMatchInlineSnapshot(`
      "{
       "type": "View",
       "props": {
        "style": {
         "gap": 18
        }
       },
       "children": [
        {
         "type": "View",
         "props": {
          "style": {
           "flexDirection": "row",
           "alignItems": "center",
           "justifyContent": "space-between",
           "gap": 12
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to circle",
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "arrow-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Back to circle"
             ]
            }
           ]
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "style": {
           "gap": 16
          }
         },
         "children": [
          {
           "type": "View",
           "props": {
            "style": {
             "gap": 6
            }
           },
           "children": [
            {
             "type": "T",
             "props": {
              "style": {}
             },
             "children": [
              "CIRCLE CARE"
             ]
            },
            {
             "type": "Heading",
             "props": {
              "style": {}
             },
             "children": [
              "Reports"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 21
              }
             },
             "children": [
              "Review reported moments for this circle. Reporter identities are never shown here."
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "accessibilityRole": "tablist",
            "style": {
             "flexDirection": "row",
             "gap": 8
            }
           },
           "children": [
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "tab",
              "accessibilityLabel": "Show open reports",
              "accessibilityState": {
               "selected": true,
               "disabled": false
              },
              "aria-disabled": false,
              "aria-selected": true,
              "disabled": false,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": [
                 {
                  "color": "#000000",
                  "fontSize": 13,
                  "fontWeight": "700"
                 },
                 {
                  "color": "#000000"
                 }
                ]
               },
               "children": [
                "Open"
               ]
              }
             ]
            },
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "tab",
              "accessibilityLabel": "Show resolved reports",
              "accessibilityState": {
               "selected": false,
               "disabled": false
              },
              "aria-disabled": false,
              "aria-selected": false,
              "disabled": false,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": [
                 {
                  "color": "#000000",
                  "fontSize": 13,
                  "fontWeight": "700"
                 },
                 false
                ]
               },
               "children": [
                "Resolved"
               ]
              }
             ]
            },
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "tab",
              "accessibilityLabel": "Show pending appeals reports",
              "accessibilityState": {
               "selected": false,
               "disabled": false
              },
              "aria-disabled": false,
              "aria-selected": false,
              "disabled": false,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": [
                 {
                  "color": "#000000",
                  "fontSize": 13,
                  "fontWeight": "700"
                 },
                 false
                ]
               },
               "children": [
                "Pending appeals"
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": {
             "gap": 10
            }
           },
           "children": [
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "button",
              "accessibilityLabel": "Open report case 5",
              "accessibilityHint": "Opens the current report details and review history.",
              "accessibilityState": {
               "disabled": false
              },
              "aria-disabled": false,
              "disabled": false,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "View",
               "props": {
                "style": {
                 "width": 40,
                 "height": 40,
                 "borderRadius": 20,
                 "alignItems": "center",
                 "justifyContent": "center",
                 "backgroundColor": "#000000",
                 "flexShrink": 0
                },
                "accessible": false
               },
               "children": [
                {
                 "type": "Icon",
                 "props": {
                  "name": "flag-outline",
                  "size": 21,
                  "color": "#000000"
                 },
                 "children": null
                }
               ]
              },
              {
               "type": "View",
               "props": {
                "style": {
                 "flex": 1,
                 "minWidth": 0,
                 "gap": 3
                }
               },
               "children": [
                {
                 "type": "T",
                 "props": {
                  "variant": "bodyStrong"
                 },
                 "children": [
                  "Case #5"
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 15,
                   "lineHeight": 21,
                   "fontWeight": "700"
                  }
                 },
                 "children": [
                  "2 reports"
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "color": "#000000",
                   "fontSize": 12,
                   "lineHeight": 18
                  }
                 },
                 "children": [
                  "Last reported 1h ago · Open"
                 ]
                }
               ]
              },
              {
               "type": "Icon",
               "props": {
                "name": "chevron-forward",
                "size": 19,
                "color": "#000000"
               },
               "children": null
              }
             ]
            },
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "button",
              "accessibilityLabel": "Open report case 6",
              "accessibilityHint": "Opens the current report details and review history.",
              "accessibilityState": {
               "disabled": false
              },
              "aria-disabled": false,
              "disabled": false,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "View",
               "props": {
                "style": {
                 "width": 40,
                 "height": 40,
                 "borderRadius": 20,
                 "alignItems": "center",
                 "justifyContent": "center",
                 "backgroundColor": "#000000",
                 "flexShrink": 0
                },
                "accessible": false
               },
               "children": [
                {
                 "type": "Icon",
                 "props": {
                  "name": "checkmark-circle-outline",
                  "size": 21,
                  "color": "#000000"
                 },
                 "children": null
                }
               ]
              },
              {
               "type": "View",
               "props": {
                "style": {
                 "flex": 1,
                 "minWidth": 0,
                 "gap": 3
                }
               },
               "children": [
                {
                 "type": "T",
                 "props": {
                  "variant": "bodyStrong"
                 },
                 "children": [
                  "Case #6"
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 15,
                   "lineHeight": 21,
                   "fontWeight": "700"
                  }
                 },
                 "children": [
                  "1 report"
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "color": "#000000",
                   "fontSize": 12,
                   "lineHeight": 18
                  }
                 },
                 "children": [
                  "Last reported 1h ago · Kept — final"
                 ]
                }
               ]
              },
              {
               "type": "Icon",
               "props": {
                "name": "chevron-forward",
                "size": 19,
                "color": "#000000"
               },
               "children": null
              }
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "paddingVertical": 14,
               "color": "#000000",
               "textAlign": "center",
               "fontSize": 12
              }
             },
             "children": [
              "You’ve reached the end of these reports."
             ]
            }
           ]
          }
         ]
        }
       ]
      }"
    `);
  });

  it("queries the selected filter", async () => {
    const renderer = await mount();
    expect(fixture.listInputs.at(0)).toMatchObject({
      circleId: 3,
      viewerScope: 9,
      filter: "open",
    });
    const chip = byType(renderer, "Pressable", (node) =>
      String(node.props.accessibilityLabel ?? "").startsWith("Show "),
    );
    expect(chip.length).toBeGreaterThan(1);
    const label = String(chip[chip.length - 1].props.accessibilityLabel);
    await press(chip[chip.length - 1]);
    expect(label).toMatch(/^Show .* reports$/);
    expect(fixture.listInputs.at(-1)).not.toMatchObject({ filter: "open" });
  });

  it("shows the empty, loading and error states", async () => {
    fixture.queuePages = [page([])];
    let renderer = await mount();
    expect(byType(renderer, "Empty")).toHaveLength(1);
    expect(snapshotTree(renderer)).toMatchInlineSnapshot(`
      "{
       "type": "View",
       "props": {
        "style": {
         "gap": 18
        }
       },
       "children": [
        {
         "type": "View",
         "props": {
          "style": {
           "flexDirection": "row",
           "alignItems": "center",
           "justifyContent": "space-between",
           "gap": 12
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to circle",
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "arrow-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Back to circle"
             ]
            }
           ]
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "style": {
           "gap": 16
          }
         },
         "children": [
          {
           "type": "View",
           "props": {
            "style": {
             "gap": 6
            }
           },
           "children": [
            {
             "type": "T",
             "props": {
              "style": {}
             },
             "children": [
              "CIRCLE CARE"
             ]
            },
            {
             "type": "Heading",
             "props": {
              "style": {}
             },
             "children": [
              "Reports"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 21
              }
             },
             "children": [
              "Review reported moments for this circle. Reporter identities are never shown here."
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "accessibilityRole": "tablist",
            "style": {
             "flexDirection": "row",
             "gap": 8
            }
           },
           "children": [
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "tab",
              "accessibilityLabel": "Show open reports",
              "accessibilityState": {
               "selected": true,
               "disabled": false
              },
              "aria-disabled": false,
              "aria-selected": true,
              "disabled": false,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": [
                 {
                  "color": "#000000",
                  "fontSize": 13,
                  "fontWeight": "700"
                 },
                 {
                  "color": "#000000"
                 }
                ]
               },
               "children": [
                "Open"
               ]
              }
             ]
            },
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "tab",
              "accessibilityLabel": "Show resolved reports",
              "accessibilityState": {
               "selected": false,
               "disabled": false
              },
              "aria-disabled": false,
              "aria-selected": false,
              "disabled": false,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": [
                 {
                  "color": "#000000",
                  "fontSize": 13,
                  "fontWeight": "700"
                 },
                 false
                ]
               },
               "children": [
                "Resolved"
               ]
              }
             ]
            },
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "tab",
              "accessibilityLabel": "Show pending appeals reports",
              "accessibilityState": {
               "selected": false,
               "disabled": false
              },
              "aria-disabled": false,
              "aria-selected": false,
              "disabled": false,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": [
                 {
                  "color": "#000000",
                  "fontSize": 13,
                  "fontWeight": "700"
                 },
                 false
                ]
               },
               "children": [
                "Pending appeals"
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "Empty",
           "props": {
            "headingLevel": 2,
            "icon": "flag-outline",
            "title": "No open reports.",
            "text": "When this circle has a report to review, it will appear here."
           },
           "children": null
          }
         ]
        }
       ]
      }"
    `);

    fixture.queuePages = undefined;
    fixture.queueFetched = false;
    fixture.queueFetching = true;
    renderer = await mount();
    expect(byType(renderer, "Loading")).toHaveLength(1);

    fixture.queueFetching = false;
    fixture.queueFetched = true;
    fixture.queueError = new Error("boom");
    renderer = await mount();
    expect(byType(renderer, "Empty")[0].props.title).toBe(
      "We couldn’t load Reports.",
    );
  });

  it("offers more reports when another page exists", async () => {
    fixture.queuePages = [page([makeCase()], { id: 5 })];
    const renderer = await mount();
    const more = byType(
      renderer,
      "Button",
      (node) => node.props.title === "Show more reports",
    );
    expect(more).toHaveLength(1);
    await press(more[0]);
    expect(fixture.fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it("locks the screen when the server denies moderation access", async () => {
    fixture.queuePages = undefined;
    fixture.queueError = { data: { code: "FORBIDDEN" } };
    const renderer = await mount();
    const empty = byType(renderer, "Empty")[0];
    expect(empty.props.title).toBe("Your moderation access changed.");
    expect(
      byProp(renderer, "accessibilityLabel", "Open report case 5"),
    ).toHaveLength(0);
    expect(snapshotTree(renderer)).toMatchInlineSnapshot(`
      "{
       "type": "View",
       "props": {
        "style": {
         "gap": 18
        }
       },
       "children": [
        {
         "type": "View",
         "props": {
          "style": {
           "flexDirection": "row",
           "alignItems": "center",
           "justifyContent": "space-between",
           "gap": 12
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to circle",
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "arrow-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Back to circle"
             ]
            }
           ]
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "accessibilityRole": "alert",
          "style": {
           "gap": 8,
           "padding": 14,
           "borderWidth": 1,
           "borderColor": "#E2B7AD",
           "borderRadius": 12,
           "backgroundColor": "#FFF8F5"
          }
         },
         "children": [
          {
           "type": "T",
           "props": {
            "style": {
             "fontSize": 14,
             "lineHeight": 21,
             "fontWeight": "700",
             "color": "#8A3428"
            }
           },
           "children": [
            "Your moderation access needs confirmation."
           ]
          },
          {
           "type": "T",
           "props": {
            "style": {
             "color": "#000000",
             "fontSize": 13,
             "lineHeight": 20
            }
           },
           "children": [
            "Your reviewer note was cleared. Refresh your current permissions before taking another action."
           ]
          },
          {
           "type": "Button",
           "props": {
            "title": "Refresh permissions",
            "secondary": true,
            "onPress": "[fn]",
            "style": {
             "alignSelf": "flex-start"
            }
           },
           "children": null
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "style": {
           "gap": 16
          }
         },
         "children": [
          {
           "type": "View",
           "props": {
            "style": {
             "gap": 6
            }
           },
           "children": [
            {
             "type": "T",
             "props": {
              "style": {}
             },
             "children": [
              "CIRCLE CARE"
             ]
            },
            {
             "type": "Heading",
             "props": {
              "style": {}
             },
             "children": [
              "Reports"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 21
              }
             },
             "children": [
              "Review reported moments for this circle. Reporter identities are never shown here."
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "accessibilityRole": "tablist",
            "style": {
             "flexDirection": "row",
             "gap": 8
            }
           },
           "children": [
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "tab",
              "accessibilityLabel": "Show open reports",
              "accessibilityState": {
               "selected": true,
               "disabled": true
              },
              "aria-disabled": true,
              "aria-selected": true,
              "disabled": true,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": [
                 {
                  "color": "#000000",
                  "fontSize": 13,
                  "fontWeight": "700"
                 },
                 {
                  "color": "#000000"
                 }
                ]
               },
               "children": [
                "Open"
               ]
              }
             ]
            },
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "tab",
              "accessibilityLabel": "Show resolved reports",
              "accessibilityState": {
               "selected": false,
               "disabled": true
              },
              "aria-disabled": true,
              "aria-selected": false,
              "disabled": true,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": [
                 {
                  "color": "#000000",
                  "fontSize": 13,
                  "fontWeight": "700"
                 },
                 false
                ]
               },
               "children": [
                "Resolved"
               ]
              }
             ]
            },
            {
             "type": "Pressable",
             "props": {
              "accessibilityRole": "tab",
              "accessibilityLabel": "Show pending appeals reports",
              "accessibilityState": {
               "selected": false,
               "disabled": true
              },
              "aria-disabled": true,
              "aria-selected": false,
              "disabled": true,
              "onPress": "[fn]",
              "style": "[fn]"
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": [
                 {
                  "color": "#000000",
                  "fontSize": 13,
                  "fontWeight": "700"
                 },
                 false
                ]
               },
               "children": [
                "Pending appeals"
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "Empty",
           "props": {
            "headingLevel": 2,
            "icon": "shield-outline",
            "title": "Your moderation access changed.",
            "text": "Refresh your current permissions before viewing or acting on these reports.",
            "action": "Refresh permissions",
            "onAction": "[fn]"
           },
           "children": null
          }
         ]
        }
       ]
      }"
    `);
    const refresh = byType(
      renderer,
      "Button",
      (node) => node.props.title === "Refresh permissions",
    )[0];
    await press(refresh);
    expect(fixture.refetchQueue).toHaveBeenCalled();
  });
});

describe("moderation workspace case detail", () => {
  it("opens a case, shows the report and returns to the queue", async () => {
    const renderer = await mount();
    await openCase(renderer);
    expect(fixture.detailInputs.at(-1)).toMatchObject({
      circleId: 3,
      viewerScope: 9,
      caseId: 5,
    });
    expect(allText(renderer)).toContain("REPORT CASE");
    expect(byType(renderer, "PostCard")).toHaveLength(1);
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note"),
    ).toHaveLength(1);
    expect(snapshotTree(renderer)).toMatchInlineSnapshot(`
      "{
       "type": "View",
       "props": {
        "style": {
         "gap": 18
        }
       },
       "children": [
        {
         "type": "View",
         "props": {
          "style": {
           "flexDirection": "row",
           "alignItems": "center",
           "justifyContent": "space-between",
           "gap": 12
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to circle",
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "arrow-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Back to circle"
             ]
            }
           ]
          },
          {
           "type": "T",
           "props": {
            "variant": "eyebrow"
           },
           "children": [
            "CIRCLE CARE"
           ]
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "style": {
           "gap": 16
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to Reports queue",
            "accessibilityState": {
             "disabled": false
            },
            "aria-disabled": false,
            "disabled": false,
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "chevron-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Reports queue"
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": {
             "gap": 6
            }
           },
           "children": [
            {
             "type": "T",
             "props": {
              "style": {}
             },
             "children": [
              "REPORT CASE"
             ]
            },
            {
             "type": "Heading",
             "props": {
              "style": {}
             },
             "children": [
              "Review reports"
             ]
            },
            {
             "type": "T",
             "props": {
              "variant": "bodyStrong"
             },
             "children": [
              "Case #5"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 21
              }
             },
             "children": [
              "2 reports · last reported 1h ago"
             ]
            },
            {
             "type": "StatusMessage",
             "props": {
              "testID": "moderation-resolution-status",
              "style": {
               "fontSize": 13,
               "lineHeight": 19
              }
             },
             "children": null
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Current moment"
             ]
            },
            {
             "type": "T",
             "props": {
              "accessibilityLabel": "Reported moment by Bo Lane",
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 20,
               "fontWeight": "700"
              }
             },
             "children": [
              "Reported moment by Bo Lane"
             ]
            },
            {
             "type": "PostCard",
             "props": {
              "post": {
               "id": 40,
               "author": {
                "id": 21,
                "name": "Bo Lane"
               },
               "text": "A moment"
              },
              "embedded": true
             },
             "children": null
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Why people reported this"
             ]
            },
            {
             "type": "View",
             "props": {
              "style": {
               "gap": 8
              }
             },
             "children": [
              {
               "type": "View",
               "props": {
                "style": {
                 "minHeight": 44,
                 "paddingVertical": 8,
                 "paddingHorizontal": 10,
                 "borderRadius": 10,
                 "backgroundColor": "#000000",
                 "flexDirection": "column",
                 "alignItems": "flex-start",
                 "gap": 4
                }
               },
               "children": [
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 14,
                   "lineHeight": 21,
                   "fontWeight": "400",
                   "minWidth": 0,
                   "width": "100%"
                  }
                 },
                 "children": [
                  "spam"
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 12,
                   "lineHeight": 18,
                   "fontWeight": "700",
                   "color": "#000000"
                  }
                 },
                 "children": [
                  "2 reports"
                 ]
                }
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Decision"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "lineHeight": 20
              }
             },
             "children": [
              "Add an optional private reviewer note. It is limited to 500 characters."
             ]
            },
            {
             "type": "Input",
             "props": {
              "label": "Resolution note",
              "accessibilityLabel": "Resolution note",
              "accessibilityHint": "Optional note for the circle’s reviewer history.",
              "value": "",
              "onChangeText": "[fn]",
              "editable": true,
              "multiline": true,
              "placeholder": "Optional note for the review history",
              "placeholderTextColor": "#000000",
              "style": [
               {
                "minHeight": 112,
                "borderWidth": 1,
                "borderColor": "#000000",
                "borderRadius": 12,
                "backgroundColor": "#000000",
                "color": "#000000",
                "fontSize": 15,
                "lineHeight": 22,
                "padding": 13,
                "textAlignVertical": "top"
               },
               false
              ]
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 12,
               "lineHeight": 18,
               "textAlign": "right"
              }
             },
             "children": [
              "0/500 Unicode code points after trimming outer whitespace. Maximum 500."
             ]
            },
            {
             "type": "StatusMessage",
             "props": {
              "tone": "error",
              "message": null
             },
             "children": null
            },
            {
             "type": "View",
             "props": {
              "onLayout": "[fn]",
              "style": [
               {
                "alignItems": "stretch",
                "gap": 10
               },
               {
                "flexDirection": "column"
               }
              ]
             },
             "children": [
              {
               "type": "Button",
               "props": {
                "title": "Keep moment",
                "accessibilityLabel": "Keep moment",
                "secondary": true,
                "loading": false,
                "disabled": false,
                "icon": "checkmark-outline",
                "onPress": "[fn]",
                "style": {
                 "width": "100%"
                }
               },
               "children": null
              },
              {
               "type": "Button",
               "props": {
                "title": "Remove moment",
                "accessibilityLabel": "Remove moment",
                "loading": false,
                "disabled": false,
                "icon": "trash-outline",
                "onPress": "[fn]",
                "style": {
                 "width": "100%"
                }
               },
               "children": null
              }
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Review history"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "lineHeight": 20
              }
             },
             "children": [
              "No final decision has been recorded yet."
             ]
            }
           ]
          }
         ]
        }
       ]
      }"
    `);
    await press(
      byProp(renderer, "accessibilityLabel", "Back to Reports queue")[0],
    );
    expect(allText(renderer)).not.toContain("REPORT CASE");
    expect(
      byProp(renderer, "accessibilityLabel", "Open report case 5"),
    ).toHaveLength(1);
  });

  it("shows loading and error states for the detail", async () => {
    fixture.detail = undefined;
    fixture.detailFetching = true;
    fixture.detailFetched = false;
    let renderer = await mount();
    await openCase(renderer);
    expect(byType(renderer, "Loading")).toHaveLength(1);

    fixture.detailFetching = false;
    fixture.detailFetched = true;
    fixture.detailError = new Error("nope");
    renderer = await mount();
    await openCase(renderer);
    expect(byType(renderer, "Empty").map((node) => node.props.title)).toContain(
      "We couldn’t load this report.",
    );
  });

  it("explains a self-review block without offering decisions", async () => {
    fixture.detail = makeDetail({
      canResolve: false,
      blockedReason: "self_review",
    });
    const renderer = await mount();
    await openCase(renderer);
    expect(allText(renderer)).toContain("You can’t review your own moment.");
    expect(byProp(renderer, "accessibilityLabel", "Keep moment")).toHaveLength(
      0,
    );
    expect(snapshotTree(renderer)).toMatchInlineSnapshot(`
      "{
       "type": "View",
       "props": {
        "style": {
         "gap": 18
        }
       },
       "children": [
        {
         "type": "View",
         "props": {
          "style": {
           "flexDirection": "row",
           "alignItems": "center",
           "justifyContent": "space-between",
           "gap": 12
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to circle",
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "arrow-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Back to circle"
             ]
            }
           ]
          },
          {
           "type": "T",
           "props": {
            "variant": "eyebrow"
           },
           "children": [
            "CIRCLE CARE"
           ]
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "style": {
           "gap": 16
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to Reports queue",
            "accessibilityState": {
             "disabled": false
            },
            "aria-disabled": false,
            "disabled": false,
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "chevron-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Reports queue"
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": {
             "gap": 6
            }
           },
           "children": [
            {
             "type": "T",
             "props": {
              "style": {}
             },
             "children": [
              "REPORT CASE"
             ]
            },
            {
             "type": "Heading",
             "props": {
              "style": {}
             },
             "children": [
              "Review reports"
             ]
            },
            {
             "type": "T",
             "props": {
              "variant": "bodyStrong"
             },
             "children": [
              "Case #5"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 21
              }
             },
             "children": [
              "2 reports · last reported 1h ago"
             ]
            },
            {
             "type": "StatusMessage",
             "props": {
              "testID": "moderation-resolution-status",
              "style": {
               "fontSize": 13,
               "lineHeight": 19
              }
             },
             "children": null
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Current moment"
             ]
            },
            {
             "type": "T",
             "props": {
              "accessibilityLabel": "Reported moment by Bo Lane",
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 20,
               "fontWeight": "700"
              }
             },
             "children": [
              "Reported moment by Bo Lane"
             ]
            },
            {
             "type": "PostCard",
             "props": {
              "post": {
               "id": 40,
               "author": {
                "id": 21,
                "name": "Bo Lane"
               },
               "text": "A moment"
              },
              "embedded": true
             },
             "children": null
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Why people reported this"
             ]
            },
            {
             "type": "View",
             "props": {
              "style": {
               "gap": 8
              }
             },
             "children": [
              {
               "type": "View",
               "props": {
                "style": {
                 "minHeight": 44,
                 "paddingVertical": 8,
                 "paddingHorizontal": 10,
                 "borderRadius": 10,
                 "backgroundColor": "#000000",
                 "flexDirection": "column",
                 "alignItems": "flex-start",
                 "gap": 4
                }
               },
               "children": [
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 14,
                   "lineHeight": 21,
                   "fontWeight": "400",
                   "minWidth": 0,
                   "width": "100%"
                  }
                 },
                 "children": [
                  "spam"
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 12,
                   "lineHeight": 18,
                   "fontWeight": "700",
                   "color": "#000000"
                  }
                 },
                 "children": [
                  "2 reports"
                 ]
                }
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Decision"
             ]
            },
            {
             "type": "View",
             "props": {
              "style": {
               "padding": 12,
               "borderRadius": 12,
               "backgroundColor": "#000000",
               "flexDirection": "row",
               "alignItems": "flex-start",
               "gap": 10
              }
             },
             "children": [
              {
               "type": "Icon",
               "props": {
                "name": "person-outline",
                "size": 20,
                "color": "#B44335"
               },
               "children": null
              },
              {
               "type": "View",
               "props": {
                "style": {
                 "flex": 1,
                 "minWidth": 0,
                 "gap": 3
                }
               },
               "children": [
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 14,
                   "lineHeight": 21,
                   "fontWeight": "700",
                   "color": "#8A3428"
                  }
                 },
                 "children": [
                  "You can’t review your own moment."
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "color": "#000000",
                   "fontSize": 13,
                   "lineHeight": 20
                  }
                 },
                 "children": [
                  "Another current owner or moderator can review this report. It will remain open until then."
                 ]
                }
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Review history"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "lineHeight": 20
              }
             },
             "children": [
              "No final decision has been recorded yet."
             ]
            }
           ]
          }
         ]
        }
       ]
      }"
    `);
  });

  it("shows a final case as resolved with no controls", async () => {
    fixture.detail = makeDetail({
      status: "kept",
      canResolve: false,
      blockedReason: "resolved",
    });
    const renderer = await mount();
    await openCase(renderer);
    expect(byProp(renderer, "accessibilityLabel", "Keep moment")).toHaveLength(
      0,
    );
    expect(snapshotTree(renderer)).toMatchInlineSnapshot(`
      "{
       "type": "View",
       "props": {
        "style": {
         "gap": 18
        }
       },
       "children": [
        {
         "type": "View",
         "props": {
          "style": {
           "flexDirection": "row",
           "alignItems": "center",
           "justifyContent": "space-between",
           "gap": 12
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to circle",
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "arrow-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Back to circle"
             ]
            }
           ]
          },
          {
           "type": "T",
           "props": {
            "variant": "eyebrow"
           },
           "children": [
            "CIRCLE CARE"
           ]
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "style": {
           "gap": 16
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to Reports queue",
            "accessibilityState": {
             "disabled": false
            },
            "aria-disabled": false,
            "disabled": false,
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "chevron-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Reports queue"
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": {
             "gap": 6
            }
           },
           "children": [
            {
             "type": "T",
             "props": {
              "style": {}
             },
             "children": [
              "REPORT CASE"
             ]
            },
            {
             "type": "Heading",
             "props": {
              "style": {}
             },
             "children": [
              "Review reports"
             ]
            },
            {
             "type": "T",
             "props": {
              "variant": "bodyStrong"
             },
             "children": [
              "Case #5"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 21
              }
             },
             "children": [
              "2 reports · last reported 1h ago"
             ]
            },
            {
             "type": "StatusMessage",
             "props": {
              "testID": "moderation-resolution-status",
              "style": {
               "fontSize": 13,
               "lineHeight": 19
              }
             },
             "children": null
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Current moment"
             ]
            },
            {
             "type": "T",
             "props": {
              "accessibilityLabel": "Reported moment by Bo Lane",
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 20,
               "fontWeight": "700"
              }
             },
             "children": [
              "Reported moment by Bo Lane"
             ]
            },
            {
             "type": "PostCard",
             "props": {
              "post": {
               "id": 40,
               "author": {
                "id": 21,
                "name": "Bo Lane"
               },
               "text": "A moment"
              },
              "embedded": true
             },
             "children": null
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Why people reported this"
             ]
            },
            {
             "type": "View",
             "props": {
              "style": {
               "gap": 8
              }
             },
             "children": [
              {
               "type": "View",
               "props": {
                "style": {
                 "minHeight": 44,
                 "paddingVertical": 8,
                 "paddingHorizontal": 10,
                 "borderRadius": 10,
                 "backgroundColor": "#000000",
                 "flexDirection": "column",
                 "alignItems": "flex-start",
                 "gap": 4
                }
               },
               "children": [
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 14,
                   "lineHeight": 21,
                   "fontWeight": "400",
                   "minWidth": 0,
                   "width": "100%"
                  }
                 },
                 "children": [
                  "spam"
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 12,
                   "lineHeight": 18,
                   "fontWeight": "700",
                   "color": "#000000"
                  }
                 },
                 "children": [
                  "2 reports"
                 ]
                }
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Decision"
             ]
            },
            {
             "type": "View",
             "props": {
              "style": {
               "padding": 12,
               "borderRadius": 12,
               "backgroundColor": "#000000",
               "flexDirection": "row",
               "alignItems": "flex-start",
               "gap": 10
              }
             },
             "children": [
              {
               "type": "Icon",
               "props": {
                "name": "lock-closed-outline",
                "size": 19,
                "color": "#000000"
               },
               "children": null
              },
              {
               "type": "View",
               "props": {
                "style": {
                 "flex": 1,
                 "minWidth": 0,
                 "gap": 3
                }
               },
               "children": [
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "color": "#000000",
                   "fontSize": 14,
                   "lineHeight": 20,
                   "fontWeight": "700"
                  }
                 },
                 "children": [
                  "Kept — final"
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "color": "#000000",
                   "fontSize": 13,
                   "lineHeight": 20
                  }
                 },
                 "children": [
                  "Final cases are read-only and later reports do not reopen them automatically."
                 ]
                }
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Review history"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "lineHeight": 20
              }
             },
             "children": [
              "No final decision has been recorded yet."
             ]
            }
           ]
          }
         ]
        }
       ]
      }"
    `);
  });
});

describe("moderation workspace decisions", () => {
  it("records a Keep decision with the bounded note and refreshes the case", async () => {
    const renderer = await mount();
    await openCase(renderer);
    await typeText(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0],
      "  looks fine  ",
    );
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0].props.value,
    ).toBe("  looks fine  ");
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(fixture.resolve).toHaveBeenCalledWith({
      circleId: 3,
      viewerScope: 9,
      caseId: 5,
      decision: "keep",
      note: "looks fine",
    });
    expect(fixture.invalidateViews).toHaveBeenCalledTimes(1);
    expect(fixture.refetchDetail).toHaveBeenCalled();
    expect(fixture.refetchQueue).toHaveBeenCalled();
    expect(fixture.invalidateFeeds).toHaveBeenCalledTimes(1);
    expect(statusMessage(renderer)).toBe("Keep decision recorded.");
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0].props.value,
    ).toBe("");
  });

  it("asks for confirmation on web before removing", async () => {
    const renderer = await mount();
    await openCase(renderer);
    await press(byProp(renderer, "accessibilityLabel", "Remove moment")[0]);
    expect(fixture.resolve).not.toHaveBeenCalled();
    expect(
      byProp(renderer, "accessibilityLabel", "Confirm removal"),
    ).toHaveLength(1);
    expect(snapshotTree(renderer)).toMatchInlineSnapshot(`
      "{
       "type": "View",
       "props": {
        "style": {
         "gap": 18
        }
       },
       "children": [
        {
         "type": "View",
         "props": {
          "style": {
           "flexDirection": "row",
           "alignItems": "center",
           "justifyContent": "space-between",
           "gap": 12
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to circle",
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "arrow-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Back to circle"
             ]
            }
           ]
          },
          {
           "type": "T",
           "props": {
            "variant": "eyebrow"
           },
           "children": [
            "CIRCLE CARE"
           ]
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "style": {
           "gap": 16
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to Reports queue",
            "accessibilityState": {
             "disabled": false
            },
            "aria-disabled": false,
            "disabled": false,
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "chevron-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Reports queue"
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": {
             "gap": 6
            }
           },
           "children": [
            {
             "type": "T",
             "props": {
              "style": {}
             },
             "children": [
              "REPORT CASE"
             ]
            },
            {
             "type": "Heading",
             "props": {
              "style": {}
             },
             "children": [
              "Review reports"
             ]
            },
            {
             "type": "T",
             "props": {
              "variant": "bodyStrong"
             },
             "children": [
              "Case #5"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 21
              }
             },
             "children": [
              "2 reports · last reported 1h ago"
             ]
            },
            {
             "type": "StatusMessage",
             "props": {
              "testID": "moderation-resolution-status",
              "style": {
               "fontSize": 13,
               "lineHeight": 19
              }
             },
             "children": null
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Current moment"
             ]
            },
            {
             "type": "T",
             "props": {
              "accessibilityLabel": "Reported moment by Bo Lane",
              "style": {
               "color": "#000000",
               "fontSize": 14,
               "lineHeight": 20,
               "fontWeight": "700"
              }
             },
             "children": [
              "Reported moment by Bo Lane"
             ]
            },
            {
             "type": "PostCard",
             "props": {
              "post": {
               "id": 40,
               "author": {
                "id": 21,
                "name": "Bo Lane"
               },
               "text": "A moment"
              },
              "embedded": true
             },
             "children": null
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Why people reported this"
             ]
            },
            {
             "type": "View",
             "props": {
              "style": {
               "gap": 8
              }
             },
             "children": [
              {
               "type": "View",
               "props": {
                "style": {
                 "minHeight": 44,
                 "paddingVertical": 8,
                 "paddingHorizontal": 10,
                 "borderRadius": 10,
                 "backgroundColor": "#000000",
                 "flexDirection": "column",
                 "alignItems": "flex-start",
                 "gap": 4
                }
               },
               "children": [
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 14,
                   "lineHeight": 21,
                   "fontWeight": "400",
                   "minWidth": 0,
                   "width": "100%"
                  }
                 },
                 "children": [
                  "spam"
                 ]
                },
                {
                 "type": "T",
                 "props": {
                  "style": {
                   "fontSize": 12,
                   "lineHeight": 18,
                   "fontWeight": "700",
                   "color": "#000000"
                  }
                 },
                 "children": [
                  "2 reports"
                 ]
                }
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Decision"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "lineHeight": 20
              }
             },
             "children": [
              "Add an optional private reviewer note. It is limited to 500 characters."
             ]
            },
            {
             "type": "Input",
             "props": {
              "label": "Resolution note",
              "accessibilityLabel": "Resolution note",
              "accessibilityHint": "Optional note for the circle’s reviewer history.",
              "value": "",
              "onChangeText": "[fn]",
              "editable": false,
              "multiline": true,
              "placeholder": "Optional note for the review history",
              "placeholderTextColor": "#000000",
              "style": [
               {
                "minHeight": 112,
                "borderWidth": 1,
                "borderColor": "#000000",
                "borderRadius": 12,
                "backgroundColor": "#000000",
                "color": "#000000",
                "fontSize": 15,
                "lineHeight": 22,
                "padding": 13,
                "textAlignVertical": "top"
               },
               {
                "opacity": 0.56
               }
              ]
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 12,
               "lineHeight": 18,
               "textAlign": "right"
              }
             },
             "children": [
              "0/500 Unicode code points after trimming outer whitespace. Maximum 500."
             ]
            },
            {
             "type": "StatusMessage",
             "props": {
              "tone": "error",
              "message": null
             },
             "children": null
            },
            {
             "type": "View",
             "props": {
              "onLayout": "[fn]",
              "style": [
               {
                "alignItems": "stretch",
                "gap": 10
               },
               {
                "flexDirection": "column"
               }
              ]
             },
             "children": [
              {
               "type": "Button",
               "props": {
                "title": "Keep moment",
                "accessibilityLabel": "Keep moment",
                "secondary": true,
                "loading": false,
                "disabled": true,
                "icon": "checkmark-outline",
                "onPress": "[fn]",
                "style": {
                 "width": "100%"
                }
               },
               "children": null
              },
              {
               "type": "Button",
               "props": {
                "title": "Remove moment",
                "accessibilityLabel": "Remove moment",
                "loading": false,
                "disabled": true,
                "icon": "trash-outline",
                "onPress": "[fn]",
                "style": {
                 "width": "100%"
                }
               },
               "children": null
              }
             ]
            },
            {
             "type": "View",
             "props": {
              "accessibilityRole": "alert",
              "accessibilityLabel": "Confirm removal",
              "style": {
               "gap": 10,
               "padding": 14,
               "borderWidth": 1,
               "borderColor": "#E2B7AD",
               "borderRadius": 12,
               "backgroundColor": "#FFF8F5"
              }
             },
             "children": [
              {
               "type": "T",
               "props": {
                "style": {
                 "fontSize": 15,
                 "lineHeight": 21,
                 "fontWeight": "700"
                }
               },
               "children": [
                "Remove this moment?"
               ]
              },
              {
               "type": "T",
               "props": {
                "style": {
                 "color": "#000000",
                 "fontSize": 13,
                 "lineHeight": 20
                }
               },
               "children": [
                "This records a final Remove decision and removes the current moment from the circle. It does not confirm provider-object erasure."
               ]
              },
              {
               "type": "View",
               "props": {
                "onLayout": "[fn]",
                "style": [
                 {
                  "alignItems": "stretch",
                  "gap": 10
                 },
                 {
                  "flexDirection": "column"
                 }
                ]
               },
               "children": [
                {
                 "type": "Button",
                 "props": {
                  "title": "Cancel",
                  "secondary": true,
                  "onPress": "[fn]",
                  "style": {
                   "width": "100%"
                  }
                 },
                 "children": null
                },
                {
                 "type": "Button",
                 "props": {
                  "title": "Confirm Remove",
                  "disabled": false,
                  "icon": "trash-outline",
                  "onPress": "[fn]",
                  "style": {
                   "width": "100%"
                  }
                 },
                 "children": null
                }
               ]
              }
             ]
            }
           ]
          },
          {
           "type": "View",
           "props": {
            "style": [
             {},
             {
              "padding": 16,
              "gap": 12
             }
            ]
           },
           "children": [
            {
             "type": "Heading",
             "props": {
              "level": 2,
              "style": {
               "fontSize": 17,
               "lineHeight": 23,
               "fontWeight": "700"
              }
             },
             "children": [
              "Review history"
             ]
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "lineHeight": 20
              }
             },
             "children": [
              "No final decision has been recorded yet."
             ]
            }
           ]
          }
         ]
        }
       ]
      }"
    `);

    await press(
      byType(renderer, "Button", (node) => node.props.title === "Cancel")[0],
    );
    expect(
      byProp(renderer, "accessibilityLabel", "Confirm removal"),
    ).toHaveLength(0);

    await press(byProp(renderer, "accessibilityLabel", "Remove moment")[0]);
    await press(
      byType(
        renderer,
        "Button",
        (node) => node.props.title === "Confirm Remove",
      )[0],
    );
    await flush();
    expect(fixture.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ caseId: 5, decision: "remove" }),
    );
    expect(statusMessage(renderer)).toBe("Remove decision recorded.");
  });

  it("uses a native alert for removal off the web", async () => {
    fixture.os = "ios";
    const renderer = await mount();
    await openCase(renderer);
    await press(byProp(renderer, "accessibilityLabel", "Remove moment")[0]);
    expect(fixture.alert).toHaveBeenCalledTimes(1);
    const [title, , buttons] = fixture.alert.mock.calls[0] as [
      string,
      string,
      { text: string; onPress?: () => void }[],
    ];
    expect(title).toBe("Remove this moment?");
    expect(buttons.map((button) => button.text)).toEqual(["Cancel", "Remove"]);
    expect(
      byProp(renderer, "accessibilityLabel", "Confirm removal"),
    ).toHaveLength(0);
    await vi.waitFor(() => undefined);
    buttons[1].onPress?.();
    await flush();
    expect(fixture.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ decision: "remove" }),
    );
  });

  it("preserves an overlimit note and blocks submission until precisely shortened", async () => {
    const renderer = await mount();
    await openCase(renderer);
    await typeText(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0],
      "x".repeat(2000),
    );
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0].props.value,
    ).toBe("x".repeat(2000));
    expect(allText(renderer)).toContain("2000/500");
    expect(
      byProp(renderer, "accessibilityLabel", "Keep moment")[0].props.disabled,
    ).toBe(true);
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(fixture.resolve).not.toHaveBeenCalled();
    await typeText(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0],
      "  " + "😀".repeat(500) + "\n",
    );
    expect(allText(renderer)).toContain("500/500");
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(fixture.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ note: "😀".repeat(500) }),
    );
  });

  it("keeps the note and reports a recoverable failure", async () => {
    fixture.resolve.mockImplementation(async () => {
      throw new Error("offline");
    });
    const renderer = await mount();
    await openCase(renderer);
    await typeText(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0],
      "keep me",
    );
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(statusMessage(renderer)).toBe(
      "We couldn’t record that decision. Please try again.",
    );
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0].props.value,
    ).toBe("keep me");
    // Controls are released again so the reviewer can retry.
    expect(
      byProp(renderer, "accessibilityLabel", "Keep moment")[0].props.disabled,
    ).toBe(false);
  });

  it("refreshes after a competing decision and still shows the failure", async () => {
    fixture.resolve.mockImplementation(async () => {
      throw { data: { code: "CONFLICT" } };
    });
    const renderer = await mount();
    await openCase(renderer);
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(fixture.invalidateViews).toHaveBeenCalled();
    expect(statusMessage(renderer)).toContain(
      "We couldn’t record that decision.",
    );
  });

  it("locks the case when the decision is denied as an authority loss", async () => {
    fixture.resolve.mockImplementation(async () => {
      throw { data: { code: "FORBIDDEN" } };
    });
    const renderer = await mount();
    await openCase(renderer);
    await typeText(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0],
      "draft",
    );
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(byProp(renderer, "accessibilityLabel", "Keep moment")).toHaveLength(
      0,
    );
    expect(byType(renderer, "Empty").map((node) => node.props.title)).toContain(
      "Your moderation access changed.",
    );
    expect(snapshotTree(renderer)).toMatchInlineSnapshot(`
      "{
       "type": "View",
       "props": {
        "style": {
         "gap": 18
        }
       },
       "children": [
        {
         "type": "View",
         "props": {
          "style": {
           "flexDirection": "row",
           "alignItems": "center",
           "justifyContent": "space-between",
           "gap": 12
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to circle",
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "arrow-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Back to circle"
             ]
            }
           ]
          },
          {
           "type": "T",
           "props": {
            "variant": "eyebrow"
           },
           "children": [
            "CIRCLE CARE"
           ]
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "accessibilityRole": "alert",
          "style": {
           "gap": 8,
           "padding": 14,
           "borderWidth": 1,
           "borderColor": "#E2B7AD",
           "borderRadius": 12,
           "backgroundColor": "#FFF8F5"
          }
         },
         "children": [
          {
           "type": "T",
           "props": {
            "style": {
             "fontSize": 14,
             "lineHeight": 21,
             "fontWeight": "700",
             "color": "#8A3428"
            }
           },
           "children": [
            "Your moderation access needs confirmation."
           ]
          },
          {
           "type": "T",
           "props": {
            "style": {
             "color": "#000000",
             "fontSize": 13,
             "lineHeight": 20
            }
           },
           "children": [
            "Your reviewer note was cleared. Refresh your current permissions before taking another action."
           ]
          },
          {
           "type": "Button",
           "props": {
            "title": "Refresh permissions",
            "secondary": true,
            "onPress": "[fn]",
            "style": {
             "alignSelf": "flex-start"
            }
           },
           "children": null
          }
         ]
        },
        {
         "type": "View",
         "props": {
          "style": {
           "gap": 16
          }
         },
         "children": [
          {
           "type": "Pressable",
           "props": {
            "accessibilityRole": "button",
            "accessibilityLabel": "Back to Reports queue",
            "accessibilityState": {
             "disabled": false
            },
            "aria-disabled": false,
            "disabled": false,
            "onPress": "[fn]",
            "style": "[fn]"
           },
           "children": [
            {
             "type": "Icon",
             "props": {
              "name": "chevron-back",
              "size": 18,
              "color": "#000000"
             },
             "children": null
            },
            {
             "type": "T",
             "props": {
              "style": {
               "color": "#000000",
               "fontSize": 13,
               "fontWeight": "700"
              }
             },
             "children": [
              "Reports queue"
             ]
            }
           ]
          },
          {
           "type": "Empty",
           "props": {
            "icon": "shield-outline",
            "title": "Your moderation access changed.",
            "text": "Refresh your current permissions before viewing or reviewing this report.",
            "action": "Refresh permissions",
            "onAction": "[fn]"
           },
           "children": null
          }
         ]
        }
       ]
      }"
    `);
  });

  it("ignores decisions while one is already being recorded", async () => {
    let release!: () => void;
    fixture.resolve.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true });
        }),
    );
    const renderer = await mount();
    await openCase(renderer);
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    expect(statusMessage(renderer)).toBe("Recording Keep decision…");
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    expect(fixture.resolve).toHaveBeenCalledTimes(1);
    expect(
      byProp(renderer, "accessibilityLabel", "Keep moment")[0].props.disabled,
    ).toBe(true);
    release();
    await flush();
    await flush();
    expect(statusMessage(renderer)).toBe("Keep decision recorded.");
  });
});
