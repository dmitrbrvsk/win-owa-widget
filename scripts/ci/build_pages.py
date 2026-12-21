"""Generate the static release list from GitHub metadata and paired release notes."""
import argparse
import json
import re
import shutil
from datetime import datetime
from html import escape
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
MARKER = "<!-- published-releases -->"
STABLE = r"v[0-9]+\.[0-9]+\.[0-9]+"
VERSION = STABLE + r"(?:-[0-9A-Za-z.-]+)?"
MONTHS = {
    "ru": "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split(),
    "en": "January February March April May June July August September October November December".split(),
}
HEADINGS = {
    "ru": ("Что изменилось", "Что вошло в релиз"),
    "en": ("Changes", "Included in this release"),
}


def plain(text):
    """Keep Markdown labels as text. Never place raw HTML or link targets in the page."""
    text = re.sub(r"\[([^\]\n]+)\]\([^ )\n]+\)", r"\1", text)
    return text.replace("**", "").replace("`", "").strip()


def read_notes(path, language):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"Missing or invalid release notes: {path}")
    text = path.read_text(encoding="utf-8")
    if len(text) > 125_000 or re.search(r"\b(?:TODO|TBD)\b|<(?:версия|version)>", text):
        raise ValueError(f"Unfinished or oversized release notes: {path}")

    # Only the lead and change bullets belong on the site, never installer instructions.
    lead = ""
    changes = []
    in_changes = False
    for line in text.splitlines():
        if line.startswith("<details"):
            break
        if line.startswith("## "):
            if in_changes:
                break
            in_changes = line[3:].strip() in HEADINGS[language]
        elif not lead and not in_changes and line.startswith("**"):
            title, end, _ = line[2:].partition("**")
            if not end or title.rstrip(":") in ("Скачать", "Download"):
                raise ValueError(f"Missing bold release introduction: {path}")
            lead = plain(title)
        elif in_changes and line.startswith("### "):
            if line[4:].startswith(("Важно", "Important", "Как включить", "Enable the new tools")):
                break
        elif in_changes and line.startswith("- "):
            changes.append(plain(line[2:]))
        elif in_changes and changes and line.startswith(("  ", "\t")) and line.strip():
            changes[-1] += " " + plain(line)
    if not lead or not changes or not all(changes):
        raise ValueError(f"Expected a bold introduction and a list of changes: {path}")
    return lead, changes


def translations(notes, tag):
    if not re.fullmatch(VERSION, tag):
        raise ValueError(f"Invalid release tag: {tag}")
    ru = read_notes(notes / f"{tag}.md", "ru")
    en = read_notes(notes / f"{tag}.en.md", "en")
    if len(ru[1]) != len(en[1]) or ru == en:
        raise ValueError(f"{tag}: check the translation and corresponding change bullets")
    return ru, en


def validate(root):
    notes = root / "docs/releases"
    version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
    tags = {f"v{version}"}
    for path in notes.glob("v*.md"):
        tag = path.stem.removesuffix(".en")
        if re.fullmatch(VERSION, tag):
            tags.add(tag)
    for tag in sorted(tags):
        translations(notes, tag)
    print(f"Checked {len(tags)} release note pairs")


def published(records, expected):
    if not isinstance(records, list):
        raise ValueError("Expected a GitHub releases array")
    dates = {}
    for record in records:
        tag = record["tag_name"]
        if record["draft"] or record["prerelease"] or not re.fullmatch(STABLE, tag):
            continue
        if tag in dates:
            raise ValueError(f"Duplicate release: {tag}")
        timestamp = datetime.fromisoformat(record["published_at"].replace("Z", "+00:00"))
        if not timestamp.tzinfo:
            raise ValueError(f"Missing time zone: {tag}")
        dates[tag] = timestamp.astimezone(ZoneInfo("Europe/Moscow"))
    if not dates or (expected and expected not in dates):
        raise ValueError(f"Missing published release: {expected or 'no stable versions'}")
    return sorted(
        dates.items(),
        key=lambda item: (item[1], tuple(map(int, item[0][1:].split(".")))),
        reverse=True,
    )


def card(notes, tag, timestamp, first):
    (title, items), (title_en, items_en) = translations(notes, tag)
    month = timestamp.month - 1
    date_ru = f"{timestamp.day} {MONTHS['ru'][month]} {timestamp.year}"
    date_en = f"{MONTHS['en'][month]} {timestamp.day}, {timestamp.year}"
    bullets = "\n".join(
        f'                <li data-en="{escape(en)}">{escape(ru)}</li>'
        for ru, en in zip(items, items_en, strict=True)
    )
    return f'''          <details{" open" if first else ""}>
            <summary>
              <span class="release-meta"><b>{tag}</b> <time datetime="{timestamp.date()}" data-en="{date_en}">{date_ru}</time></span>
              <span data-en="{escape(title_en)}">{escape(title)}</span>
            </summary>
            <div class="release-body">
              <ul>
{bullets}
              </ul>
              <a class="text-link" href="https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/{tag}" data-en="{tag} on GitHub">Релиз {tag} на GitHub</a>
            </div>
          </details>'''


def build(docs, records, output, expected=""):
    if docs.is_symlink() or any(path.is_symlink() for path in docs.rglob("*")):
        raise ValueError("Symlinks are not allowed in the Pages artifact")
    if docs.resolve() in output.resolve().parents:
        raise ValueError("Build outside docs/")
    template = (docs / "index.html").read_text(encoding="utf-8")
    if template.count(MARKER) != 1:
        raise ValueError("Expected exactly one release list placeholder")
    releases = published(records, expected)
    cards = "\n".join(card(docs / "releases", tag, date, index == 0)
                      for index, (tag, date) in enumerate(releases))
    shutil.copytree(docs, output)
    (output / "index.html").write_text(template.replace(MARKER, cards), encoding="utf-8")
    print(f"Built release history ({len(releases)}) in {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--check", action="store_true", help="Validate both languages offline")
    source.add_argument("--releases", type=Path, help="Paginated GitHub releases merged into one JSON array")
    parser.add_argument("--output", type=Path, help="New directory for the complete static site")
    parser.add_argument("--expect", default="", help="Fail if this stable tag is missing")
    args = parser.parse_args()
    if args.check:
        validate(ROOT)
    elif not args.output:
        parser.error("--releases requires --output")
    else:
        build(ROOT / "docs", json.loads(args.releases.read_text(encoding="utf-8")), args.output, args.expect)
