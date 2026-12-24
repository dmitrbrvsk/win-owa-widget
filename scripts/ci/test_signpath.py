"""Offline release tests. No credentials, real signing requests or release writes."""
import base64
import gzip
import hashlib
import json
import os
import shutil
import struct
import subprocess
import tempfile
import unittest
from contextlib import chdir
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import signpath as sp
from test_workflow import command

ROOT = Path.cwd()
VERSION = json.loads(Path("package.json").read_text())["version"]
NODE = shutil.which("node")
PUBLISHER = "CN=Fixture, O=Fixture"


def yaml(*paths):
    # Use the project's parser, including YAML anchor expansion.
    program = """
      const fs = require('node:fs'), {parse} = require('yaml');
      console.log(JSON.stringify(process.argv.slice(1).map(p => parse(fs.readFileSync(p, 'utf8')))));
    """
    return json.loads(subprocess.check_output([NODE, "-e", program, *[Path(p).resolve() for p in paths]], cwd=ROOT))


BUILD, CHECKS, FINISH = yaml(".github/workflows/build.yml", ".github/workflows/checks.yml",
                            ".github/actions/finish-windows/action.yml")


def pe(cpu=0x8664, marker=b"payload"):
    data = bytearray(512)
    data[:2] = b"MZ"
    struct.pack_into("<I", data, 60, 128)
    struct.pack_into("<4sH", data, 128, b"PE\0\0", cpu)
    struct.pack_into("<H", data, 152, 0x10B if cpu == 0x14C else 0x20B)
    return data + marker


def simulate_signature(data):
    data = bytearray(data)
    data.extend(bytes(-len(data) % 8))
    struct.pack_into("<I", data, 152 + 64, 42)
    directory = 152 + (96 if data[152:154] == b"\x0b\x01" else 112) + 32
    struct.pack_into("<II", data, directory, len(data), 16)
    return data + bytes(16)


class RoutingTests(unittest.TestCase):
    def mode(self, **changes):
        env = dict(os.environ, GITHUB_REPOSITORY="dmitrbrvsk/win-owa-widget", GITHUB_REF="refs/heads/master",
                   GITHUB_EVENT_NAME="push", ENABLED="true", HAS_PFX="false", ORGANIZATION="org",
                   POLICY="manual", PROJECT="widget", APPS="apps", INSTALLERS="nsis", PUBLISHER=PUBLISHER)
        env.update(changes)
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp, "output")
            result = subprocess.run(["bash", "-c", command("Select signing mode")],
                                    env=dict(env, GITHUB_OUTPUT=str(out)), capture_output=True)
            return out.read_text().strip() if result.returncode == 0 else None

    def test_unsigned_default_and_explicit_opt_in(self):
        self.assertEqual(self.mode(ENABLED="", ORGANIZATION="", PUBLISHER=""), "enabled=false")
        self.assertEqual(self.mode(ENABLED="false", HAS_PFX="true"), "enabled=false")
        self.assertEqual(self.mode(), "enabled=true")
        self.assertEqual(self.mode(GITHUB_EVENT_NAME="workflow_dispatch"), "enabled=true")
        self.assertFalse(CHECKS["on"]["workflow_call"]["inputs"]["signpath"]["default"])

    def test_invalid_configuration_or_untrusted_origin_stops(self):
        for key in ("ORGANIZATION", "POLICY", "PROJECT", "APPS", "INSTALLERS", "PUBLISHER"):
            self.assertIsNone(self.mode(**{key: " "}))
        for changes in (dict(ENABLED="yes"), dict(HAS_PFX="true"), dict(APPS="nsis"),
                        dict(GITHUB_REPOSITORY="fork/widget"), dict(GITHUB_REF="refs/heads/dev"),
                        dict(GITHUB_EVENT_NAME="pull_request")):
            self.assertIsNone(self.mode(**changes))

    def test_only_read_only_approval_jobs_get_the_token(self):
        jobs = BUILD["jobs"]
        self.assertNotIn("SIGNPATH_API_TOKEN", str(CHECKS))
        self.assertEqual({key for key, job in jobs.items() if "SIGNPATH_API_TOKEN" in str(job)},
                         {"sign-apps", "sign-installers"})
        self.assertIn("operation != 'skip'", jobs["sign-apps"]["if"])
        self.assertEqual(jobs["package-signed"]["needs"], "sign-apps")
        self.assertIn("package-signed", jobs["sign-installers"]["needs"])
        self.assertIn("sign-installers", jobs["finish-signed"]["needs"])
        for key in ("sign-apps", "sign-installers"):
            job = jobs[key]
            self.assertEqual(job["permissions"], {"actions": "read", "contents": "read"})
            self.assertEqual(job["environment"], "signpath")
            self.assertNotIn("checkout", str(job))
            self.assertNotIn("continue-on-error", str(job))
            guard, request, _ = job["steps"]
            self.assertRegex(request["uses"], r"^SignPath/github-action-submit-signing-request@[a-f0-9]{40}$")
            self.assertTrue(request["with"]["wait-for-completion"])
            for token, artifact, valid in (("false", "42", False), ("true", "", False), ("true", "42", True)):
                env = dict(os.environ, HAS_TOKEN=token, INPUT_ID=artifact, CONFIGURATION="fixture")
                self.assertEqual(subprocess.run(["bash", "-c", guard["run"]], env=env).returncode == 0, valid)
        gate = jobs["release"]["if"]
        self.assertIn("enabled == 'true' && needs.finish-signed.result == 'success'", gate)
        self.assertIn("enabled == 'false' && needs.finish-signed.result == 'skipped'", gate)
        self.assertIn("artifact-ids", jobs["release"]["steps"][0]["with"])
        self.assertEqual(jobs["finish-signed"]["steps"][-1]["uses"], "./.github/actions/finish-windows")


class ArtifactTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(chdir(self.enterContext(tempfile.TemporaryDirectory())))
        self.enterContext(patch.dict(os.environ, OWA_UPDATE_PUBLISHER=PUBLISHER))
        for name in ("package.json", "electron-builder.yml", "electron-builder.arm64.yml"):
            shutil.copyfile(ROOT / name, name)
        Path("scripts").symlink_to(ROOT / "scripts", target_is_directory=True)
        for key in sp.TARGETS:
            dest = Path("apps", "unpacked-" + key)
            (dest / "resources").mkdir(parents=True)
            (dest / sp.APP).write_bytes(pe(0xAA64 if key == "arm64" else 0x8664, key.encode()))
            (dest / "other.dll").write_bytes(b"excluded")

    def test_pe_and_architecture(self):
        f = Path("test.exe")
        f.write_bytes(pe())
        expected = sp.payload(f, False, 0x8664)
        with self.assertRaises(ValueError):
            sp.payload(f, False, 0xAA64)
        with self.assertRaises(ValueError):
            sp.payload(f, True)
        f.write_bytes(simulate_signature(pe()))
        self.assertEqual(sp.payload(f, True), expected)
        with self.assertRaises(ValueError):
            sp.payload(f, False)
        f.write_bytes(f.read_bytes() + b"extra")
        with self.assertRaises(ValueError):
            sp.payload(f, True)

    def test_reject_untrusted_or_swapped_result(self):
        original = Path("app.exe")
        original.write_bytes(pe())
        files = {Path("x64", sp.APP): original}
        signed = sp.SIGNED / "x64" / sp.APP
        signed.parent.mkdir(parents=True)
        with self.assertRaises(ValueError):
            sp.verify(files, VERSION)
        signed.write_bytes(simulate_signature(pe()))
        with patch.object(sp, "inspect_windows", side_effect=RuntimeError("untrusted")):
            with self.assertRaises(RuntimeError):
                sp.verify(files, VERSION)
        with patch.object(sp, "inspect_windows"):
            sp.verify(files, VERSION)
            signed.write_bytes(simulate_signature(pe(marker=b"changed")))
            with self.assertRaisesRegex(ValueError, "different executable"):
                sp.verify(files, VERSION)
            (sp.SIGNED / "extra.dll").touch()
            with self.assertRaisesRegex(ValueError, "contents"):
                sp.verify(files, VERSION)

    def test_reject_unsigned_portable_copy(self):
        signed = Path("signed.exe")
        signed.write_bytes(simulate_signature(pe()))
        with ZipFile("test.zip", "w") as archive:
            archive.writestr(sp.APP, pe())
        with self.assertRaisesRegex(ValueError, "Portable executable"):
            sp.check_portable("test.zip", signed)

    def test_package_uses_signed_apps_and_stages_only_two_installers(self):
        real_run = subprocess.run
        packaged = []

        def build(args, **kwargs):
            if args[0] in ("node", NODE):
                if args[1].endswith("check-fuses.mjs"):
                    return
                return real_run(args, **kwargs)
            self.assertEqual(args[0], "yarn.cmd")
            self.assertEqual(args[2], "--prepackaged")
            key = args[3].removeprefix("apps/unpacked-")
            packaged.append(key)
            app = Path(args[3], sp.APP).read_bytes()
            self.assertEqual(app, (sp.SIGNED / key / sp.APP).read_bytes())
            if key == "portable":
                with ZipFile(f"release/OWA-Widget-{VERSION}-portable-x64.zip", "w") as archive:
                    archive.writestr(sp.APP, app)
            else:
                channel, = yaml(Path(args[3], "resources/app-update.yml"))
                self.assertEqual(channel["publisherName"], [PUBLISHER])
                self.assertEqual(channel.get("channel"), "arm64" if key == "arm64" else None)
                suffix = "-arm64" if key == "arm64" else ""
                Path(f"release/OWA-Widget-Setup-{VERSION}{suffix}.exe").write_bytes(pe(0x14C, app))

        with patch.object(sp, "inspect_windows"), patch.object(subprocess, "run", build):
            sp.run("apps")
            self.assertEqual({p.relative_to(sp.REQUEST) for p in sp.REQUEST.rglob("*") if p.is_file()},
                             {Path(key, sp.APP) for key in sp.TARGETS})
            sp.REQUEST.rename(sp.SIGNED)
            for f in sp.SIGNED.rglob("*.exe"):
                f.write_bytes(simulate_signature(f.read_bytes()))
            sp.RELEASE.mkdir()
            sp.run("package")
            self.assertCountEqual(packaged, sp.TARGETS)
            self.assertEqual({f.name for f in sp.REQUEST.iterdir()},
                             {f"OWA-Widget-Setup-{VERSION}{suffix}.exe" for suffix in ("", "-arm64")})

    def archives(self):
        Path("portable").mkdir()
        Path("mcp").mkdir()
        Path(f"portable/OWA-Widget-{VERSION}-portable-x64.zip").write_bytes(b"portable")
        for arch in ("x64", "arm64"):
            Path(f"mcp/OWA-Widget-MCP-{VERSION}-{arch}.zip").write_bytes(b"mcp")

    def test_mcp_cannot_replace_verified_files(self):
        self.archives()
        sp.RELEASE.mkdir()
        (sp.RELEASE / "latest.yml").write_bytes(b"verified")
        Path("mcp/latest.yml").write_bytes(b"stale")
        with self.assertRaisesRegex(ValueError, "Unexpected mcp"):
            sp.collect_archives(VERSION)
        self.assertEqual((sp.RELEASE / "latest.yml").read_bytes(), b"verified")

    def test_final_bytes_drive_both_channels_winget_and_manifest(self):
        self.archives()
        sp.REQUEST.mkdir()
        sp.SIGNED.mkdir()
        for suffix in ("", "-arm64"):
            name = f"OWA-Widget-Setup-{VERSION}{suffix}.exe"
            raw = pe(0x14C, (suffix.encode() + b"fixture") * 18000)
            (sp.REQUEST / name).write_bytes(raw)
            (sp.SIGNED / name).write_bytes(simulate_signature(raw))
        with patch.object(sp, "inspect_windows"):
            sp.run("finish")

        for channel, suffix in (("latest", ""), ("arm64", "-arm64")):
            name = f"OWA-Widget-Setup-{VERSION}{suffix}.exe"
            data = (sp.SIGNED / name).read_bytes()
            self.assertEqual((sp.RELEASE / name).read_bytes(), data)
            info, = yaml(sp.RELEASE / f"{channel}.yml")
            digest = base64.b64encode(hashlib.sha512(data).digest()).decode()
            self.assertEqual((info["version"], info["path"], info["sha512"]), (VERSION, name, digest))
            self.assertEqual(info["files"], [dict(url=name, size=len(data), sha512=digest)])
            with gzip.open(sp.RELEASE / (name + ".blockmap")) as stream:
                blockmap = json.load(stream)
            self.assertEqual(blockmap["version"], "2")
            entry, = blockmap["files"]
            offset = entry["offset"]
            for size, checksum in zip(entry["sizes"], entry["checksums"], strict=True):
                chunk = data[offset:offset + size]
                self.assertEqual(base64.b64decode(checksum), hashlib.blake2b(chunk, digest_size=18).digest())
                offset += size
            self.assertEqual(offset, len(data))

        steps = FINISH["runs"]["steps"]
        subprocess.run(["bash", "-eo", "pipefail", "-c", steps[0]["run"]], check=True)
        if "-" not in VERSION:
            folder = subprocess.check_output([NODE, "scripts/generate-winget.mjs"], text=True).strip()
            manifest, = yaml(next(Path(folder).glob("*.installer.yaml")))
            for installer in manifest["Installers"]:
                data = (sp.SIGNED / installer["InstallerUrl"].split("/")[-1]).read_bytes()
                self.assertEqual(installer["InstallerSha256"], hashlib.sha256(data).hexdigest().upper())
        with chdir(sp.RELEASE):
            Path("RELEASE-NOTES.md").write_text("notes")
            subprocess.run(["bash", "-eo", "pipefail", "-c", steps[3]["run"]], check=True, capture_output=True)
            check = ["bash", "-eo", "pipefail", "-c", command("Verify the checksums")]
            subprocess.run(check, check=True)
            Path("arm64.yml").write_text("stale")
            self.assertNotEqual(subprocess.run(check, capture_output=True).returncode, 0)


if __name__ == "__main__":
    unittest.main()
