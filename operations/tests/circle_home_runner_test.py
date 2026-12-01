"""Runner-only safety tests; fake tool processes, never open a database connection."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

# Driver behavior is not exercised here. Do not require a locally installed psycopg just to
# test runner environment/cleanup control flow before CI provisions its actual PG17 tools.
_driver = types.ModuleType("psycopg")
_driver.sql = types.SimpleNamespace()
sys.modules["psycopg"] = _driver
spec = importlib.util.spec_from_file_location(
    "circle_home_runner", Path(__file__).resolve().parents[2] / "scripts/run-circle-home-e2e.py"
)
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)

INBOX_MIGRATIONS = (
    "operations/migrations/0026_circles_inbox_snapshot.sql",
    "operations/migrations/0027_circles_ops_inbox_snapshot_health.sql",
)


class RunnerSafety(unittest.TestCase):
    def simulate(self, *, stop_fails=False, partial_start=False, suite="circle-home"):
        folder = Path(tempfile.mkdtemp(prefix="circle-home-runner-unit-"))
        calls = []
        processes = []
        evidence = None
        try:
            def tooling(argv, env, **_kwargs):
                calls.append(argv)
                if argv[-1] == "start" and partial_start:
                    (folder / "data").mkdir()
                    (folder / "data/postmaster.pid").write_text("123\n")
                    raise subprocess.TimeoutExpired("fixture-start", 1)
                if argv[-1] == "stop" and stop_fails:
                    raise RuntimeError("fixed synthetic stop failure")

            def process(argv, **_kwargs):
                processes.append(argv)
                if argv[-1] == "--version":
                    output = "initdb (PostgreSQL) 17.11\n" if "initdb" in argv[0] else "v22.23.4\n"
                    return types.SimpleNamespace(returncode=0, stdout=output)
                return types.SimpleNamespace(returncode=0, stdout="")

            output = io.StringIO()
            with patch.object(Path, "is_file", return_value=True), \
                 patch.object(runner.tempfile, "mkdtemp", return_value=str(folder)), \
                 patch.object(runner, "checked", side_effect=tooling), \
                 patch.object(runner, "apply_fixture_schema"), \
                 patch.object(runner.subprocess, "run", side_effect=process), \
                 contextlib.redirect_stdout(output):
                code = runner.main(["--suite", suite])
            evidence = json.loads(output.getvalue().splitlines()[-1])
            return code, evidence, calls, processes, folder.exists()
        finally:
            if folder.exists():
                shutil.rmtree(folder)

    def test_child_environment_excludes_database_and_signing_credentials(self):
        with patch.dict(runner.os.environ, {
            "DATABASE_URL": "redacted-placeholder",
            "SUPABASE_DATABASE_URL": "redacted-placeholder",
            "CIRCLES_SESSION_SECRET": "redacted-placeholder",
            "PGPASSWORD": "redacted-placeholder",
        }):
            env = runner.fixture_environment(Path("/tmp/synthetic-home"))
        for key in ("DATABASE_URL", "SUPABASE_DATABASE_URL", "CIRCLES_SESSION_SECRET", "PGPASSWORD"):
            self.assertNotIn(key, env)
        self.assertEqual(env["NODE_ENV"], "test")

    def test_clean_success_removes_fixture(self):
        code, evidence, calls, _processes, remains = self.simulate()
        self.assertEqual(code, 0)
        self.assertTrue(evidence["passed"])
        self.assertTrue(evidence["disposable_fixture_removed"])
        self.assertFalse(remains)
        self.assertTrue(any(call[-1] == "stop" for call in calls))
        activity_code, activity_evidence, _activity_calls, processes, activity_remains = self.simulate(suite="activity")
        self.assertEqual(activity_code, 0)
        self.assertEqual(activity_evidence["suite"], "activity-isolated-http-e2e")
        self.assertFalse(activity_remains)
        activity_run = next(argv for argv in processes if "vitest.mjs" in argv[1])
        self.assertEqual(activity_run[activity_run.index("--config") + 1], "e2e/activity.e2e.config.ts")
        with patch.object(Path, "is_file", return_value=True):
            for suite in ("circle-home", "activity", "moderation"):
                self.assertEqual(
                    runner.fixture_migrations(suite),
                    runner.BASELINE_AND_FEATURE_MIGRATIONS
                    + runner.ACTIVITY_MIGRATIONS
                    + runner.MODERATION_MIGRATIONS
                    + (runner.STORIES_MIGRATION,)
                    + INBOX_MIGRATIONS
                    + runner.PHASE1_SCHEMA_MIGRATIONS
                    + (runner.MEDIA_PREFIX_MIGRATION,),
                )

        moderation_code, moderation_evidence, _moderation_calls, processes, moderation_remains = self.simulate(suite="moderation")
        self.assertEqual(moderation_code, 0)
        self.assertEqual(moderation_evidence["suite"], "moderation-isolated-http-e2e")
        self.assertFalse(moderation_remains)
        moderation_run = next(argv for argv in processes if "vitest.mjs" in argv[1])
        self.assertEqual(
            moderation_run[moderation_run.index("--config") + 1],
            "e2e/moderation.e2e.config.ts",
        )

    def test_moderation_migration_pair_is_never_orphaned(self):
        available = {
            "operations/migrations/0010_circles_activity_inbox.sql",
            "operations/migrations/0011_circles_ops_activity_health.sql",
            "operations/migrations/0012_circles_moderation.sql",
            *INBOX_MIGRATIONS,
            runner.STORIES_MIGRATION,
            *runner.PHASE1_SCHEMA_MIGRATIONS,
            runner.MEDIA_PREFIX_MIGRATION,
        }

        class FixtureRoot:
            def joinpath(self, path):
                return types.SimpleNamespace(is_file=lambda: path in available)

        with patch.object(runner, "PROJECT_ROOT", FixtureRoot()):
            # Existing suites do not receive an orphan schema migration while it is authored.
            self.assertNotIn(
                "operations/migrations/0012_circles_moderation.sql",
                runner.fixture_migrations("circle-home"),
            )
            self.assertNotIn(
                "operations/migrations/0012_circles_moderation.sql",
                runner.fixture_migrations("activity"),
            )
            with self.assertRaisesRegex(RuntimeError, "0012 and 0013"):
                runner.fixture_migrations("moderation")
            for missing in INBOX_MIGRATIONS:
                available.remove(missing)
                try:
                    for suite in ("circle-home", "activity"):
                        with self.assertRaisesRegex(RuntimeError, "Inbox fixtures require the complete schema/health pair"):
                            runner.fixture_migrations(suite)
                finally:
                    available.add(missing)
            available.remove(runner.MEDIA_PREFIX_MIGRATION)
            try:
                with self.assertRaisesRegex(RuntimeError, "media-prefix migration"):
                    runner.fixture_migrations("circle-home")
            finally:
                available.add(runner.MEDIA_PREFIX_MIGRATION)

    def test_stop_failure_cannot_report_success_or_remove_live_data(self):
        code, evidence, calls, _processes, remains = self.simulate(stop_fails=True)
        self.assertEqual(code, 1)
        self.assertFalse(evidence["passed"])
        self.assertFalse(evidence["disposable_fixture_removed"])
        self.assertTrue(remains)
        self.assertTrue(any("immediate" in call for call in calls))

    def test_partial_start_timeout_still_stops_its_owned_cluster(self):
        code, evidence, calls, _processes, remains = self.simulate(partial_start=True)
        self.assertEqual(code, 1)
        self.assertFalse(evidence["passed"])
        self.assertTrue(evidence["disposable_fixture_removed"])
        self.assertTrue(any(call[-1] == "stop" for call in calls))
        self.assertFalse(remains)

if __name__ == "__main__":
    unittest.main()
