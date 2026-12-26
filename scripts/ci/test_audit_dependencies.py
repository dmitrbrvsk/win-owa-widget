"""Check the Yarn audit policy without a registry or GitHub connection."""
import io
import json
import os
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import audit_dependencies as audit


def advisory(severity, name="example", version="1.0.0"):
    return json.dumps({"value": name, "children": {
        "ID": 123, "Severity": severity, "Tree Versions": [version],
        "URL": "https://github.com/advisories/GHSA-abcd-1234-defg",
    }})


class AuditTests(unittest.TestCase):
    def run_report(self, status, *lines, failure=None, cve="CVE-2026-12345"):
        output = io.StringIO()
        result = subprocess.CompletedProcess(audit.COMMAND, status, "\n".join(lines), "")
        with tempfile.TemporaryDirectory() as tmp:
            summary = Path(tmp) / "summary.md"
            with (patch.dict(os.environ, GITHUB_STEP_SUMMARY=str(summary)),
                  patch("subprocess.run", return_value=result, side_effect=failure),
                  patch.object(audit, "cve_for", return_value=cve),
                  redirect_stdout(output)):
                code = audit.main()
            return code, output.getvalue(), summary.read_text()

    def test_clean_report(self):
        code, log, summary = self.run_report(0)
        self.assertEqual(code, 0)
        self.assertNotIn("::warning", log)
        self.assertIn("No advisories", summary)

    def test_warnings_do_not_block_and_duplicate_ranges_share_a_row(self):
        lines = [advisory("low"), advisory("moderate"),
                 advisory("moderate", version="2.0.0")]

        code, log, summary = self.run_report(1, *lines)

        self.assertEqual(code, 0)
        self.assertEqual(log.count("::warning"), 1)
        self.assertEqual(log.count("::notice"), 1)
        self.assertIn("1.0.0, 2.0.0", summary)
        self.assertIn("https://www.cve.org/CVERecord?id=CVE-2026-12345", summary)

    def test_high_and_critical_each_block_without_a_cve(self):
        for severity in ("high", "critical"):
            with self.subTest(severity=severity):
                code, log, summary = self.run_report(1, advisory(severity), cve=None)
                self.assertEqual(code, 1)
                self.assertIn("::error", log)
                self.assertIn(f"| {severity.title()} |", summary)
                self.assertIn("https://github.com/advisories/GHSA-abcd-1234-defg", summary)

    def test_mixed_report_preserves_warnings_and_blocks(self):
        code, log, summary = self.run_report(1, advisory("moderate"), advisory("high"))
        self.assertEqual(code, 1)
        self.assertEqual(log.count("::warning"), 1)
        self.assertEqual(log.count("::error"), 1)
        self.assertLess(summary.index("| High |"), summary.index("| Moderate |"))

    def test_cve_lookup_failure_keeps_the_ghsa_and_error(self):
        findings = audit.parse_report(1, advisory("high"))

        with patch.object(audit, "urlopen", side_effect=TimeoutError()), redirect_stdout(io.StringIO()) as log:
            summary = audit.report(findings)

        self.assertIn("::error", log.getvalue())
        self.assertIn("https://github.com/advisories/GHSA-abcd-1234-defg", summary)

    def test_errors_cannot_be_mistaken_for_findings(self):
        for status, lines in [(1, []), (1, ["registry unavailable"]), (2, [advisory("low")]),
                              (0, [advisory("high")]), (1, [advisory("unexpected")]),
                              (1, [advisory("low"), '{"type":"error"}'])]:
            with self.subTest(status=status, lines=lines):
                code, log, summary = self.run_report(status, *lines)
                self.assertEqual(code, 2)
                self.assertIn("::error", log)
                self.assertIn("Audit failed", summary)

    def test_missing_yarn_or_timeout_blocks(self):
        for error in [FileNotFoundError(), subprocess.TimeoutExpired(audit.COMMAND, 180)]:
            with self.subTest(error=error):
                code, _, _ = self.run_report(1, failure=error)
                self.assertEqual(code, 2)

    def test_registry_data_cannot_inject_commands_or_links(self):
        item = json.loads(advisory("moderate", "pkg|x\n::error::fake"))
        item["children"]["URL"] = "https://example.invalid/advisory"

        code, log, summary = self.run_report(1, json.dumps(item))

        self.assertEqual(code, 0)
        self.assertEqual(len(log.splitlines()), 1)
        self.assertNotIn("example.invalid", summary)
        self.assertNotIn("pkg|x", summary)


if __name__ == "__main__":
    unittest.main()
