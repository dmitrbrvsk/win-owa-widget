"""Exercise the actual workflow commands offline, without credentials or a checkout in release."""
import hashlib
import json
import os
import re
import subprocess
import tempfile
import textwrap
import unittest
from contextlib import chdir
from pathlib import Path
from unittest.mock import patch

WORKFLOW = Path(".github/workflows/build.yml").read_text()
CHECKS = Path(".github/workflows/checks.yml").read_text()
SYNC = Path(".github/workflows/release-notes.yml").read_text()
RELEASE = WORKFLOW.split("\n  release:\n")[1].split("\n  timings:")[0]


def command(name):
    block = WORKFLOW.split("      - name: " + name + "\n")[1].split("        run: |\n")[1]
    return textwrap.dedent(re.split(r"\n {0,9}\S", block, maxsplit=1)[0])


class WorkflowTests(unittest.TestCase):
    def test_release_gates(self):
        self.assertNotIn("release delete", RELEASE)
        self.assertNotIn("actions/checkout", RELEASE)
        self.assertLess(RELEASE.index("Verify the checksums"), RELEASE.index("Attest build provenance"))
        self.assertLess(RELEASE.index("Attest build provenance"), RELEASE.index("Replace assets"))
        self.assertIn("if: needs.release-plan.outputs.operation == 'replace' && github.event_name == 'workflow_dispatch' && inputs.republish == true", RELEASE)
        self.assertIn("needs: [lint, test, validate, windows, windows-mcp]", CHECKS)
        for job in ("windows", "windows-mcp"):
            block = CHECKS.split(f"\n  {job}:\n")[1].split("\n\n  ")[0]
            self.assertIn("retention-days: 30", block)

    def test_isolation_and_retention(self):
        self.assertIn("queue: max", WORKFLOW)
        self.assertNotIn("cancel-in-progress:", WORKFLOW)
        self.assertIn("cancel-in-progress: ${{ github.event_name == 'pull_request' }}", CHECKS)
        self.assertNotIn("contents: write", CHECKS)
        self.assertIn("retention-days: ${{ github.event_name == 'pull_request' && 7 || 30 }}", CHECKS)
        self.assertNotIn("pull-requests: write", Path(".github/workflows/dependency-review.yml").read_text())
        self.assertIn("needs: validate", SYNC)
        self.assertIn("release-notes.mjs --check-all", SYNC.split("  sync:")[0])
        self.assertNotIn("contents: write", SYNC.split("  sync:")[0])
        self.assertIn("needs.release-plan.outputs.operation != 'skip'", WORKFLOW)
        self.assertIn("Verify published release", RELEASE)

    def test_historical_notes(self):
        script = Path("scripts/release-notes.mjs").resolve()
        with tempfile.TemporaryDirectory() as tmp, chdir(tmp):
            Path("scripts").mkdir()
            Path("scripts/release-notes.mjs").write_bytes(script.read_bytes())
            Path("package.json").write_text('{"version":"2.0.0"}')
            notes = Path("docs/releases")
            notes.mkdir(parents=True)
            valid = "## Что изменилось\n- Пункт\n"
            (notes / "v2.0.0.md").write_text(valid)
            old = notes / "v1.0.0.md"
            for body in ("", "no heading", valid + "TODO", valid + "x" * 125001, valid):
                old.write_text(body)
                cmd = ["node", "scripts/release-notes.mjs", "--check-all"]
                self.assertEqual(subprocess.run(cmd, capture_output=True).returncode == 0, body == valid)

    @unittest.skipUnless(hasattr(os, "O_NOFOLLOW"), "requires no-follow opens")
    def test_reject_linked_notes(self):
        script = Path("scripts/release-notes.mjs").resolve()
        with tempfile.TemporaryDirectory() as tmp, chdir(tmp):
            Path("scripts").mkdir()
            Path("scripts/release-notes.mjs").write_bytes(script.read_bytes())
            Path("package.json").write_text('{"version":"2.0.0"}')
            notes = Path("docs/releases")
            notes.mkdir(parents=True)
            (notes / "v2.0.0.md").write_text("## Что изменилось\n- Пункт\n")
            (notes / "v1.0.0.md").symlink_to("v2.0.0.md")
            result = subprocess.run(["node", "scripts/release-notes.mjs", "--check-all"],
                                    capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("ELOOP", result.stderr)

    def test_plan(self):
        tag = "v2.0.0-rc.1"
        published = dict(tag_name=tag, id=501, draft=False)
        cases = [
            ([], False, "stage"),
            ([dict(published, draft=True)], False, "stage"),
            ([published], False, "skip"),
            ([published], True, "replace"),
            ([dict(published, immutable=True)], True, None),
            ([published, published], False, None),
        ]
        for releases, manual, operation in cases:
            with self.subTest(operation=operation), tempfile.TemporaryDirectory() as tmp:
                output = Path(tmp, "out")
                env = dict(os.environ, GITHUB_REPOSITORY="test/repo", GITHUB_OUTPUT=str(output),
                           REPUBLISH=str(manual).lower(), VERSION=tag[1:])
                mock = "gh() { echo '[]'; echo '" + json.dumps(releases) + "'; }\n"
                result = subprocess.run(["bash", "-c", mock + command("Plan publication")],
                                        env=env, capture_output=True)
                if operation is None:
                    self.assertNotEqual(result.returncode, 0)
                else:
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertIn("operation=" + operation, output.read_text())
                    self.assertIn("prerelease=true", output.read_text())
                    if operation == "replace":
                        self.assertIn("id=501", output.read_text())

    def test_published_downloads_and_tag(self):
        with tempfile.TemporaryDirectory() as tmp, chdir(tmp):
            Path("release").mkdir()
            payload = dict(tag_name="v1.0.0", draft=False, prerelease=False, assets=[])
            for name in ("setup.exe", "app.zip", "setup.exe.blockmap", "latest.yml", "arm64.yml", "SHA256SUMS.txt"):
                Path("release", name).write_bytes(b"fixture")
                payload["assets"].append(dict(name=name, state="uploaded",
                                              digest="sha256:" + hashlib.sha256(b"fixture").hexdigest()))
            env = dict(os.environ, GITHUB_REPOSITORY="test/repo", GITHUB_SHA="current",
                       PRERELEASE="false", VERSION="1.0.0", RUNNER_TEMP=tmp)
            def verify(commit):
                mock = ("gh() { if [[ $2 == */commits/* ]]; then echo " + commit +
                        "; else echo '" + json.dumps(payload) + "'; fi; }\n")
                return subprocess.run(["bash", "-c", mock + command("Verify published release")],
                                      env=env, capture_output=True).returncode
            self.assertEqual(verify("current"), 0)
            self.assertNotEqual(verify("stale"), 0)
            payload["assets"][0]["digest"] = "wrong"
            self.assertNotEqual(verify("current"), 0)

    def test_manifest(self):
        with tempfile.TemporaryDirectory() as tmp, chdir(tmp):
            def check():
                return subprocess.run(["bash", "-eo", "pipefail", "-c", command("Verify the checksums")],
                                      capture_output=True).returncode

            Path("RELEASE-NOTES.md").write_text("notes")
            Path("setup.exe").write_bytes(b"setup")
            Path("app.zip").write_bytes(b"portable")
            metadata = ["setup.exe.blockmap", "latest.yml", "arm64.yml"]
            for name in metadata:
                Path(name).write_bytes(name.encode())
            manifest = subprocess.check_output(["sha256sum", "--binary", "setup.exe", "app.zip", *metadata])
            Path("SHA256SUMS.txt").write_bytes(manifest.replace(b"\n", b"\r\n"))
            self.assertEqual(check(), 0)
            for name in metadata:
                with self.subTest(asset=name):
                    Path(name).write_bytes(b"changed")
                    self.assertNotEqual(check(), 0)
                    Path(name).write_bytes(name.encode())
            Path("extra.zip").touch()
            self.assertNotEqual(check(), 0)
            Path("extra.zip").unlink()
            Path("setup.exe").write_bytes(b"changed")
            self.assertNotEqual(check(), 0)

    def test_timings_across_pages_and_attempts(self):
        def job(name, attempt, day, end):
            return dict(name=name, run_attempt=attempt, conclusion="success", steps=[],
                        started_at=f"2026-01-0{day}T00:00:00Z", completed_at=f"2026-01-0{day}T00:00:{end}Z")

        pages = [
            {"jobs": [job("lint", 1, 1, 20), job("test", 1, 1, 30)]},
            {"jobs": [job("lint", 2, 1, 20), job("test", 2, 2, 10), job("Build timings", 2, 2, 55)]},
        ]
        output = subprocess.check_output(
            ["jq", "-sr", "--argjson", "attempt", "2", "-f", "scripts/ci/build-timings.jq"],
            input="\n".join(map(json.dumps, pages)), text=True)
        self.assertIn("**Attempt #2** · Elapsed: 10s · Runner time: 10s", output)
        self.assertIn("**All attempts** · Elapsed: 40s · Runner time: 1m 0s", output)
        self.assertNotIn("| lint |", output)


class DraftTests(unittest.TestCase):
    def exercise(self, scenario, preview=False):
        tag = "v1.0.0" + ("-rc.1" if preview else "")
        env = dict(VERSION=tag[1:], GH_REPO="test/project", GITHUB_SHA="commit", GH_TOKEN="mock",
                   PRERELEASE=str(preview).lower(), MANUAL="false")
        release = dict(id=45, tag_name=tag, target_commitish="commit", draft=True,
                       author={"login": "github-actions[bot]"}, assets=[])
        if scenario == "foreign":
            release["author"]["login"] = "maintainer"
        if scenario == "resume":
            release["assets"] = [dict(id=10, name="setup.exe", state="starter")]
        requests = []

        def api(args, input=None, text=False):
            if "--paginate" in args:
                return "" if scenario == "new" else json.dumps(release)
            path = args[2].removeprefix("repos/test/project/")
            requests.append((args[4], path))
            if path.startswith("git/matching-refs/"):
                return json.dumps([{"ref": "refs/tags/" + tag, "object": {"sha": "other"}}]
                                  if scenario == "wrong-tag" else [])
            if path == "releases/assets/10":
                self.assertEqual(args[4], "DELETE")
                release["assets"].clear()
                return ""
            self.assertIn(path, ("releases", "releases/45"))
            if input:
                release.update(json.loads(input))
            return json.dumps(release)

        def put(method, url, stream, headers):
            self.assertTrue(release["draft"])
            self.assertEqual(method, "POST")
            self.assertTrue(url.startswith("/repos/test/project/releases/45/assets?name="))
            digest = hashlib.sha256(stream.read()).hexdigest()
            release["assets"].append(dict(name=Path(stream.name).name, state="uploaded",
                                          digest="sha256:" + digest if scenario != "corrupt" else "bad"))

        with tempfile.TemporaryDirectory() as tmp, chdir(tmp), patch.dict(os.environ, env, clear=True):
            Path("release").mkdir()
            for name in ("setup.exe", "app.zip", "setup.exe.blockmap", "latest.yml", "arm64.yml", "SHA256SUMS.txt", "RELEASE-NOTES.md"):
                Path("release", name).write_text("fixture")
            with patch("subprocess.check_output", api), patch("http.client.HTTPSConnection") as conn:
                conn.return_value.request.side_effect = put
                conn.return_value.getresponse.return_value.status = 201
                script = command("Create or resume draft")
                if scenario in ("foreign", "wrong-tag", "corrupt"):
                    with self.assertRaises(RuntimeError):
                        exec(script, {})
                    self.assertTrue(release["draft"])
                    self.assertNotIn(("PATCH", "releases/45"), requests)
                else:
                    exec(script, {})
                    self.assertFalse(release["draft"])
                    self.assertEqual(release["prerelease"], preview)
                    self.assertEqual(release["make_latest"], "false" if preview else "legacy")
                    self.assertEqual({a["name"] for a in release["assets"]}, {
                        "setup.exe", "app.zip", "setup.exe.blockmap", "latest.yml", "arm64.yml", "SHA256SUMS.txt"
                    })
                    self.assertEqual(("POST", "releases") in requests, scenario == "new")

    def test_create_and_resume(self):
        for scenario in ("new", "resume"):
            for preview in (False, True):
                with self.subTest(scenario=scenario, preview=preview):
                    self.exercise(scenario, preview)

    def test_stop_before_publishing(self):
        for scenario in ("foreign", "wrong-tag", "corrupt"):
            with self.subTest(scenario=scenario):
                self.exercise(scenario)


class RepublishTests(unittest.TestCase):
    def exercise(self, failure=None):
        # The mock applies edits before raising to simulate a lost response from GitHub.
        names = ["setup.exe", "app.zip", "setup.exe.blockmap", "latest.yml", "arm64.yml", "SHA256SUMS.txt"]
        original = {i: {"id": i, "name": n} for i, n in enumerate(names, 1)}
        assets = {i: dict(a) for i, a in original.items()}
        release = {"tag_name": "v1.0.0", "body": "old notes", "draft": False, "prerelease": False}
        ref = {"sha": "original"}
        env = dict(VERSION="1.0.0", GH_REPO="test/project", GITHUB_RUN_ID="11",
                   GITHUB_RUN_ATTEMPT="1", GITHUB_SHA="new", RELEASE_ID="10", PRERELEASE="false")

        def upload(args, check):
            self.assertEqual(args[:4], ["gh", "release", "upload", "v1.0.0"])
            for i, path in enumerate(args[4:], 11):
                digest = hashlib.sha256(path.read_bytes()).hexdigest()
                assets[i] = dict(id=i, name=path.name, digest="sha256:" + digest)
                if failure == "upload":
                    raise RuntimeError("upload")
                if failure == "digest":
                    assets[i]["digest"] = "invalid"

        def api(args, input):
            _, _, endpoint, _, method = args[:5]
            path = endpoint.removeprefix("repos/test/project/")
            data = json.loads(input) if input else {}
            if path == "releases/10":
                release.update(data)
                if failure == "notes" and data.get("body") == "new notes":
                    raise RuntimeError("notes")
                return json.dumps(dict(release, assets=list(assets.values())))
            if path in ("git/ref/tags/v1.0.0", "git/refs/tags/v1.0.0"):
                ref.update(data)
                if failure == "tag" and ref["sha"] == "new":
                    raise RuntimeError("tag")
                return json.dumps({"object": ref})
            self.assertTrue(path.startswith("releases/assets/"))
            key = int(path.split("/")[-1])
            if method == "DELETE":
                del assets[key]
                return ""
            self.assertEqual(method, "PATCH")
            self.assertFalse(any(k != key and a["name"] == data["name"] for k, a in assets.items()))
            assets[key].update(data)
            if failure == "rename" and key == 12 and data["name"] == "app.zip":
                raise RuntimeError("rename")
            return "{}"

        with tempfile.TemporaryDirectory() as tmp, chdir(tmp), patch.dict(os.environ, env, clear=True):
            Path("release").mkdir()
            for name in names + ["RELEASE-NOTES.md"]:
                Path("release", name).write_text("new notes")
            with patch("subprocess.run", upload), patch("subprocess.check_output", api):
                script = command("Replace assets with rollback")
                if failure:
                    with self.assertRaises(RuntimeError):
                        exec(script, {})
                    self.assertEqual(assets, original)
                    self.assertEqual(release["body"], "old notes")
                    self.assertEqual(ref["sha"], "original")
                else:
                    exec(script, {})
                    self.assertEqual(set(assets), set(range(11, 11 + len(names))))
                    self.assertEqual([a["name"] for a in assets.values()], names)
                    self.assertEqual(release["body"], "new notes")
                    self.assertEqual(ref["sha"], "new")

    def test_publish(self):
        self.exercise()

    def test_rollback(self):
        for failure in ("upload", "digest", "rename", "notes", "tag"):
            with self.subTest(failure=failure):
                self.exercise(failure)


if __name__ == "__main__":
    unittest.main()
