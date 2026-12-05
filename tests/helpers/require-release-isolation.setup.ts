import { assertReleaseFixtureEnvironment } from "../../scripts/lib/release-isolation.mjs";
export default function setup() {
  assertReleaseFixtureEnvironment();
}
