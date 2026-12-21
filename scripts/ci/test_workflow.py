"""Exercise the actual workflow commands offline, without credentials or a checkout in release."""
import hashlib
import json
import os
import subprocess
import tempfile
import textwrap
import unittest
from contextlib import chdir
from pathlib import Path
from unittest.mock import patch

WORKFLOW = Path(".github/workflows/build.yml").read_text()
RELEASE = WORKFLOW.split("\n  release:\n")[1].split("\n  timings:")[0]


def command(name):
    step = RELEASE.split("      - name: " + name + "\n")[1].split("\n      - ")[0]
    return textwrap.dedent(step.split("        run: |\n")[1])


class WorkflowTests(unittest.TestCase):
    def test_release_gates(self):
        self.assertNotIn("release delete", RELEASE)
        self.assertNotIn("actions/checkout", RELEASE)
        self.assertLess(RELEASE.index("Verify the checksums"), RELEASE.index("Attest build provenance"))
        self.assertLess(RELEASE.index("Attest build provenance"), RELEASE.index("Replace assets"))
        self.assertIn("if: steps.rel.outputs.id != '' && github.event_name == 'workflow_dispatch' && inputs.republish == true", RELEASE)
        self.assertIn("needs: [lint, test, validate, windows, windows-mcp]", WORKFLOW)
        for job in ("windows", "windows-mcp"):
            block = WORKFLOW.split(f"\n  {job}:\n")[1].split("\n\n  ")[0]
            self.assertIn("retention-days: 30", block)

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


class RepublishTests(unittest.TestCase):
    def exercise(self, failure=None):
        # The mock applies edits before raising to simulate a lost response from GitHub.
        names = ["setup.exe", "app.zip", "setup.exe.blockmap", "latest.yml", "arm64.yml", "SHA256SUMS.txt"]
        original = {i: {"id": i, "name": n} for i, n in enumerate(names, 1)}
        assets = {i: dict(a) for i, a in original.items()}
        release = {"tag_name": "v1.0.0", "body": "old notes", "draft": False}
        ref = {"sha": "original"}
        env = dict(VERSION="1.0.0", GH_REPO="test/project", GITHUB_RUN_ID="11",
                   GITHUB_RUN_ATTEMPT="1", GITHUB_SHA="new", RELEASE_ID="10")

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
