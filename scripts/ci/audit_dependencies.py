"""Apply the release policy to Yarn 4's newline-delimited audit report."""
import json
import os
import re
import subprocess
import sys
from functools import cache
from http.client import HTTPException
from pathlib import Path
from time import monotonic
from urllib.request import urlopen

LEVELS = {"critical": "error", "high": "error", "moderate": "warning", "low": "notice"}
GHSA = r"GHSA-[a-z0-9]{4}(?:-[a-z0-9]{4}){2}"
COMMAND = ["yarn", "npm", "audit", "--all", "--recursive", "--severity", "low", "--json"]


def annotate(level, message):
    # Registry data must never introduce a second Actions command.
    safe = message.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
    print(f"::{level} title=Dependency audit::{safe}")


def parse_report(status, stdout):
    # Yarn returns 1 for both findings and operational errors. Only accept complete findings.
    if status == 0 and not stdout.strip():
        return {}
    if status != 1 or not stdout.strip():
        raise ValueError(f"Unexpected Yarn audit result (exit {status})")
    findings = {}
    for line in stdout.splitlines():
        item = json.loads(line)
        name, data = item["value"], item["children"]
        severity, versions = data["Severity"], data["Tree Versions"]
        if not (isinstance(name, str) and name and severity in LEVELS
                and isinstance(versions, list) and versions
                and all(isinstance(v, str) and v for v in versions)):
            raise ValueError("Invalid Yarn advisory")
        # npm can assign separate IDs to version ranges for the same advisory.
        match = re.fullmatch(r"https://github\.com/advisories/(" + GHSA + ")", data.get("URL", ""))
        reference = match[1] if match else str(data["ID"])
        findings.setdefault((severity, name, reference), set()).update(versions)
    return findings


@cache
def cve_for(ghsa):
    # CVE metadata is optional. The audit decision only depends on the Yarn report.
    try:
        with urlopen(f"https://api.github.com/advisories/{ghsa}", timeout=3) as response:
            data = json.load(response)
            cve = data.get("cve_id") if isinstance(data, dict) else None
            if isinstance(cve, str) and re.fullmatch(r"CVE-\d{4}-\d{4,}", cve):
                return cve
    except (OSError, HTTPException, ValueError):
        pass
    return None


def code(value):
    # Keep arbitrary registry strings inside one Markdown table cell.
    return "`" + re.sub(r"[`|\r\n]", " ", value) + "`"


def report(findings):
    if not findings:
        return "No advisories at Low or above.\n"
    rows = ["| Severity | Package | Installed versions | Advisory |",
            "| --- | --- | --- | --- |"]
    # Limit optional lookups even when many advisories are reported at once.
    lookup_deadline = monotonic() + 15
    for severity, name, ref in sorted(findings, key=lambda key: list(LEVELS).index(key[0])):
        versions = ", ".join(sorted(findings[severity, name, ref]))
        link = code(ref)
        if re.fullmatch(GHSA, ref):
            link = f"[{ref}](https://github.com/advisories/{ref})"
            cve = cve_for(ref) if monotonic() < lookup_deadline else None
            if cve:
                link += f" · [{cve}](https://www.cve.org/CVERecord?id={cve})"
        annotate(LEVELS[severity], f"{severity.upper()} {name} {versions} ({ref})")
        rows.append(f"| {severity.title()} | {code(name)} | {code(versions)} | {link} |")
    return "\n".join(rows) + "\n"


def run_audit():
    result = subprocess.run(COMMAND, capture_output=True, text=True, timeout=180)
    try:
        return parse_report(result.returncode, result.stdout)
    except (KeyError, TypeError, ValueError) as error:
        detail = (result.stderr or result.stdout or "No output from Yarn")[:500]
        raise ValueError(f"{error}. {detail}") from error


def main():
    try:
        findings = run_audit()
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        annotate("error", f"Could not complete Yarn audit: {error}")
        summary = "Audit failed. See the step log for details.\n"
        status = 2
    else:
        summary = report(findings)
        status = int(any(LEVELS[level] == "error" for level, _, _ in findings))
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(path).open("a", encoding="utf-8") as output:
            output.write("## Dependency audit\n\n" + summary)
    else:
        print(summary)
    return status


if __name__ == "__main__":
    sys.exit(main())
