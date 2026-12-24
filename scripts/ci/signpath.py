"""Prepare and consume the two restricted SignPath artifacts on Windows."""
import argparse
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
from pathlib import Path
from zipfile import ZipFile

APP = "OWA Widget.exe"
TARGETS = {"x64": "package:x64:nsis", "arm64": "package:arm64", "portable": "package:x64:zip"}
REQUEST = Path("request")
SIGNED = Path("signed")
RELEASE = Path("release")


def inspect_windows(file, version, signed):
    # Keep Windows' trust decision separate from our byte-for-byte comparison.
    subprocess.run(["pwsh", "-NoProfile", "-NonInteractive", "-Command", """
        $ErrorActionPreference = 'Stop'
        $file = Get-Item -LiteralPath $env:CHECK_FILE
        $info = $file.VersionInfo
        $numeric = ($env:CHECK_VERSION -split '-', 2)[0] + '.0'
        if ($info.ProductName -cne 'OWA Widget' -or $info.FileVersion -cne $env:CHECK_VERSION -or
            $info.ProductVersion -cnotin ($env:CHECK_VERSION, $numeric)) {
            throw "Unexpected product or version in $file"
        }
        $sig = Get-AuthenticodeSignature -LiteralPath $file.FullName
        if ($env:CHECK_SIGNED -eq 'yes') {
            if ($sig.Status -ne 'Valid' -or $sig.SignatureType -ne 'Authenticode' -or
                $sig.SignerCertificate.Subject -cne $env:OWA_UPDATE_PUBLISHER.Trim()) {
                throw "Invalid SignPath signature or publisher in $file"
            }
        } elseif ($sig.Status -ne 'NotSigned') { throw "Expected unsigned input in $file" }
    """], check=True, env=dict(os.environ, CHECK_FILE=str(file.resolve()), CHECK_VERSION=version,
                               CHECK_SIGNED="yes" if signed else "no"))


def payload(file, signed, machine=None):
    """Allow only the PE checksum, security directory, alignment and appended certificate to change."""
    data = bytearray(file.read_bytes())
    pe, = struct.unpack_from("<I", data, 60)
    if data[:2] != b"MZ" or data[pe:pe + 4] != b"PE\0\0":
        raise ValueError(f"Invalid PE header in {file}")
    if machine is not None and struct.unpack_from("<H", data, pe + 4)[0] != machine:
        raise ValueError(f"Unexpected CPU architecture in {file}")
    optional = pe + 24
    magic, = struct.unpack_from("<H", data, optional)
    directory = optional + {0x10B: 96, 0x20B: 112}[magic] + 4 * 8
    offset, size = struct.unpack_from("<II", data, directory)
    if signed:
        if offset < directory + 8 or offset % 8 or size < 8 or offset + size != len(data):
            raise ValueError(f"Invalid certificate table in {file}")
        del data[offset:]
    elif offset or size:
        raise ValueError(f"Unexpected certificate in {file}")
    data[optional + 64:optional + 68] = bytes(4)
    data[directory:directory + 8] = bytes(8)
    data.extend(bytes(-len(data) % 8))
    return hashlib.sha256(data).digest()


def stage(files, version):
    REQUEST.mkdir()
    for name, source in files.items():
        inspect_windows(source, version, False)
        payload(source, False, machine_for(name))
        dest = REQUEST / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, dest)


def machine_for(name):
    # Both NSIS stubs can be x86. Only the application PE identifies the target architecture.
    if name.name == APP:
        return 0xAA64 if name.parent.name == "arm64" else 0x8664
    return None


def verify(files, version):
    if not os.environ.get("OWA_UPDATE_PUBLISHER", "").strip():
        raise ValueError("Missing SignPath publisher")
    entries = list(SIGNED.rglob("*"))
    if any(p.is_symlink() or (os.name == "nt" and os.path.isjunction(p)) for p in entries) or {
        p.relative_to(SIGNED).as_posix() for p in entries if not p.is_dir()
    } != {p.as_posix() for p in files}:
        raise ValueError("Unexpected signed artifact contents")
    for name, original in files.items():
        result = SIGNED / name
        inspect_windows(result, version, True)
        if payload(original, False, machine_for(name)) != payload(result, True, machine_for(name)):
            raise ValueError(f"SignPath returned a different executable for {name}")


def check_portable(archive, expected):
    with ZipFile(archive) as package:
        matches = [f for f in package.infolist() if f.filename.casefold() == APP.casefold()]
        if len(matches) != 1 or matches[0].filename != APP:
            raise ValueError("Missing or ambiguous portable executable")
        with package.open(matches[0]) as actual, expected.open("rb") as source:
            if hashlib.file_digest(actual, "sha256").digest() != hashlib.file_digest(source, "sha256").digest():
                raise ValueError("Portable executable differs from the signed app")


def collect_archives(version):
    # A ZIP artifact must never be able to overwrite a verified installer or channel.
    for folder, expected in {
        "portable": {f"OWA-Widget-{version}-portable-x64.zip"},
        "mcp": {f"OWA-Widget-MCP-{version}-{arch}.zip" for arch in ("x64", "arm64")},
    }.items():
        if {p.name for p in Path(folder).iterdir()} != expected:
            raise ValueError(f"Unexpected {folder} downloads")
        for name in expected:
            shutil.copyfile(Path(folder, name), RELEASE / name)


def run(step):
    version = json.loads(Path("package.json").read_text(encoding="utf-8"))["version"]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?", version):
        raise ValueError("Invalid release version")
    apps = {Path(key) / APP: Path("apps", f"unpacked-{key}", APP) for key in TARGETS}
    installers = [Path(f"OWA-Widget-Setup-{version}{suffix}.exe") for suffix in ("", "-arm64")]
    if step == "apps":
        stage(apps, version)
    elif step == "package":
        verify(apps, version)
        for name, dest in apps.items():
            shutil.copyfile(SIGNED / name, dest)
        subprocess.run(["node", "scripts/check-fuses.mjs", *apps.values()], check=True)
        subprocess.run(["node", "scripts/check-update-metadata.mjs", "--configure-signed"], check=True)
        for key, script in TARGETS.items():
            # The input directory is the tested Electron tree with the approved EXE restored.
            subprocess.run(["yarn.cmd", script, "--prepackaged", f"apps/unpacked-{key}"], check=True)
        check_portable(RELEASE / f"OWA-Widget-{version}-portable-x64.zip", SIGNED / "portable" / APP)
        stage({name: RELEASE / name for name in installers}, version)
    elif step == "finish":
        verify({name: REQUEST / name for name in installers}, version)
        # Fresh runner. No pre-signing maps, channel files or WinGet hashes reach this directory.
        RELEASE.mkdir()
        for name in installers:
            shutil.copyfile(SIGNED / name, RELEASE / name)
        subprocess.run(["node", "scripts/check-update-metadata.mjs", "--finish-signed"], check=True)
        collect_archives(version)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=("apps", "package", "finish"))
    run(parser.parse_args().step)
