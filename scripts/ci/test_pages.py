"""Offline regression tests for the release history on GitHub Pages."""
import json
import re
import tempfile
import unittest
from pathlib import Path

from build_pages import MARKER, ROOT, build, published, validate


def release(tag, date="2026-12-20T21:15:00Z", **flags):
    return {"tag_name": tag, "published_at": date, "draft": False, "prerelease": False, **flags}


class PagesTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.docs = self.root / "docs"
        self.notes = self.docs / "releases"
        self.notes.mkdir(parents=True)
        self.output = self.root / "output"
        (self.root / "package.json").write_text(json.dumps({"version": "2.0.0"}))
        (self.docs / "index.html").write_text(f"<main>{MARKER}</main>")
        (self.docs / "media").mkdir()
        (self.docs / "media/cover.webp").write_bytes(b"cover")
        self.ru = self.notes / "v2.0.0.md"
        self.en = self.notes / "v2.0.0.en.md"
        self.ru.write_text('**События**\n## Что изменилось\n- **Новый день.** Календарь\n')
        self.en.write_text('**Events**\n## Changes\n- **New day.** Calendar\n')

    def test_build_uses_published_tags_and_preserves_static_assets(self):
        rows = [release("v2.0.0"), release("v1.4.1", draft=True),
                release("v3.0.0", prerelease=True), release("v4.0.0-rc.1")]
        build(self.docs, rows, self.output, "v2.0.0")
        html = (self.output / "index.html").read_text()
        self.assertIn('datetime="2026-12-21" data-en="December 21, 2026">21 декабря 2026', html)
        self.assertIn('data-en="Events">События', html)
        self.assertIn('data-en="New day. Calendar">Новый день. Календарь', html)
        self.assertIn('/releases/tag/v2.0.0"', html)
        self.assertEqual(html.count("<details"), 1)
        self.assertEqual((self.docs / "index.html").read_text(), f"<main>{MARKER}</main>")
        self.assertEqual((self.output / "media/cover.webp").read_bytes(), b"cover")

    def test_newest_first_by_publication_time_then_numeric_version(self):
        records = [release("v1.10.0"), release("v1.9.0"), release("v2.0.0", "2026-12-20T21:14:00Z")]
        self.assertEqual([tag for tag, _ in published(records, "")], ["v1.10.0", "v1.9.0", "v2.0.0"])

    def test_no_incomplete_or_duplicate_history(self):
        for rows in ([], [release("v1.0.0")], [release("v2.0.0")] * 2,
                     [release("../private")], [release("v2.0.0", "2026-12-21")]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                build(self.docs, rows, self.output, "v2.0.0")
            self.assertFalse(self.output.exists())

    def test_corrected_notes_are_escaped_and_install_instructions_are_omitted(self):
        self.en.write_text('**A "title"**\n## Changes\n- [Edited](https://example.org) & <img>\n'
                           '  second line\n<details>\n## Installation\n- setup.exe\n')
        build(self.docs, [release("v2.0.0")], self.output)
        html = (self.output / "index.html").read_text()
        self.assertIn('data-en="A &quot;title&quot;"', html)
        self.assertIn('Edited &amp; &lt;img&gt; second line', html)
        self.assertNotIn("setup.exe", html)
        self.assertNotIn("example.org", html)

    def test_checks_current_historical_and_english_only_notes(self):
        for filename in ("v1.0.0.en.md", "v1.0.0.md"):
            path = self.notes / filename
            path.write_text(self.ru.read_text())
            with self.assertRaises(ValueError):
                validate(self.root)
            path.unlink()
        self.en.unlink()
        self.ru.unlink()
        with self.assertRaises(ValueError):
            validate(self.root)

    def test_rejects_bad_translations_before_publication(self):
        original = self.en.read_text()
        for body in ("", original + "TODO", original + "<version>", original + "- Extra",
                     original.replace("Changes", "Installation"), self.ru.read_text(),
                     original.replace("**Events**", "**Download:** [x64](file.exe)"),
                     original.replace("**Events**", "")):
            self.en.write_text(body)
            with self.subTest(body=body), self.assertRaises(ValueError):
                validate(self.root)

    def test_rejects_symlink_and_lost_template_marker(self):
        self.en.unlink()
        self.en.symlink_to(self.ru)
        with self.assertRaises(ValueError):
            build(self.docs, [release("v2.0.0")], self.output)
        self.en.unlink()
        for text in ("", MARKER * 2):
            (self.docs / "index.html").write_text(text)
            with self.assertRaisesRegex(ValueError, "placeholder"):
                build(self.docs, [release("v2.0.0")], self.output)

    def test_downloads_use_latest_release_outside_history(self):
        template = (ROOT / "docs/index.html").read_text()
        urls = re.findall(r'href="https://github.com/dmitrbrvsk/win-owa-widget/releases/([^"]*)"', template)
        self.assertTrue(urls)
        self.assertEqual(set(urls), {"latest"})
        mcp = template.split('id="mcp"', 1)[1].split('</section>', 1)[0]
        self.assertIn('/releases/latest"', mcp)

    def test_video_overview_and_localized_media(self):
        build(ROOT / "docs", [release("v1.0.0")], self.output)
        page = (self.output / "index.html").read_text()
        self.assertIn('id="demo"', page)
        self.assertIn('<video id="overview-video"', page)
        for language in ("ru", "en"):
            for theme in ("light", "dark"):
                suffix = "-en" if language == "en" else ""
                for view in ("calendar", "invitation"):
                    asset = self.output / "media" / f"pages-overview-{view}-{theme}{suffix}.jpg"
                    self.assertGreater(asset.stat().st_size, 0, asset.name)
                for extension in ("mp4", "webp"):
                    asset = self.output / "media" / f"owa-widget-{language}-{theme}.{extension}"
                    self.assertGreater(asset.stat().st_size, 0, asset.name)

    def test_real_template_and_legacy_headings(self):
        rows = [release("v1.0.0"), release("v1.5.0")]
        build(ROOT / "docs", rows, self.output)
        page = (self.output / "index.html").read_text()
        section = page.split('id="releases"', 1)[1].split('</section>', 1)[0]
        self.assertEqual(section.count('class="release-meta"'), 2)
        self.assertLess(section.index("v1.5.0 on GitHub"), section.index("v1.0.0 on GitHub"))
        self.assertEqual(section.count("<details open>"), 1)
        self.assertLess(section.index("<details open>"), section.index("v1.5.0 on GitHub"))
        self.assertNotIn("data-order=", section)
        self.assertNotIn(MARKER, page)


if __name__ == "__main__":
    unittest.main()
