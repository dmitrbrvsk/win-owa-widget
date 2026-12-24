# Release descriptions

[Русский](README.md) | English

Each published release has a Russian description and a matching English translation. The Russian file becomes the GitHub Release body: user-facing changes first, then an expandable section for installation and file verification. Its English link opens the matching translated file in the repository. The English file is not published as a second release body.

## Preparing a new version

1. Update `version` in `package.json` and run `yarn install` to check consistency with `yarn.lock`.
2. Create both release-note files for the same version from [the Russian template](TEMPLATE.md) and [the English template](TEMPLATE.en.md). For example, the 1.5.0 release uses `docs/releases/v1.5.0.md` and `docs/releases/v1.5.0.en.md`.
3. Describe changes since the previous release in both languages: new features, fixes and important limitations. Replace every unfinished template entry and version placeholder, check installer names, and remove sections that do not apply. Keep the language links paired. The Russian description must link to the English file on `master` so it is accessible from GitHub Releases.
4. Run `node scripts/release-notes.mjs --check` and the usual project checks. The script validates the Russian release body used for publication; also review the English translation for completeness, placeholders and correct links.
5. After pushing to `master`, the **Build** workflow checks the Russian description and passes it, with the build artifacts, to the publication step. A missing file for the current version, a missing change list or leftover placeholders causes the check to fail.

Release text is not taken from commit titles or generated from a generic product description. Both language versions live alongside the code and are reviewed with the changes.

English translations added later do not exist in older release tags. Link to the [current English security policy](https://github.com/dmitrbrvsk/win-owa-widget/blob/master/SECURITY.en.md) on `master`; do not imply that it describes the exact state of an old release. Keep source links pinned to their original release tags where those tags exist.

## Update history in the widget

Use a `- ` list in the “Changes” section. The summary uses up to three items from “Highlights” or the change list. The full history keeps wrapped lines, paragraphs and `###` subheadings. Keep installation instructions outside this section.

Run `yarn test whatsNew` to check both languages. The catalog is embedded during the app build.

## Correcting a published description

Edit both matching language files and push to `master`. The **Release notes** workflow updates the body of an existing published release from its Russian file; its English link opens the updated translation. The workflow can also be started manually in GitHub Actions.

Synchronization changes only the description field: it does not create or delete releases, move tags, change installers or publication dates, or change which release is the latest. It creates nothing for a version that has not been published yet; the normal **Build** publication uses that description later.

## Overall release history

When preparing a version, update both [CHANGELOG.md](../../CHANGELOG.md) and [CHANGELOG.en.md](../../CHANGELOG.en.md): briefly describe notable user-facing changes and move them from the Unreleased section under the version number. Use the publication date in Moscow time. The GitHub Release description contains version details and installation instructions; the changelog keeps the overall history without repeating installation instructions.

If CI fails before publication, fix the cause and rebuild with the same version number. Do not reuse an already published number for different contents. Do not list prepared but unpublished versions as completed releases; explain a gap alongside the actual published version when necessary.

## Website release history

Write a short bold introduction and list the changes under `## Что изменилось` and `## Changes`. Keep bullets in the same order and use the same number in both languages. Run `python3 scripts/ci/build_pages.py --check` (Python 3.11+) to validate all pairs. CI runs this check before publishing and syncing.

**Build** calls **Pages** after verifying a stable release. **Release notes** calls it after syncing corrections from `master`. The generator reads published stable tags and dates from GitHub, converts dates to Moscow time and inserts the translated notes into a copy of [docs/index.html](../index.html). Edit both Markdown files. The generated HTML stays in the Pages artifact.

For initial setup, select **Settings → Pages → Build and deployment → Source → GitHub Actions**. To republish without rebuilding the app, run **Actions → Pages → Run workflow** on `master`. Other branches can build the site without deploying it. A failed build leaves the previous site online.

For a local preview, run these commands from the repository root in Bash with GitHub CLI configured and jq installed.

```bash
tmp=$(mktemp -d)
gh api --paginate 'repos/dmitrbrvsk/win-owa-widget/releases?per_page=100' | jq -s 'add' > "$tmp/releases.json"
python3 scripts/ci/build_pages.py --releases "$tmp/releases.json" --output "$tmp/site"
python3 -m http.server 8000 --bind 127.0.0.1 --directory "$tmp/site"
```

[http://127.0.0.1:8000/#releases](http://127.0.0.1:8000/#releases)

## SignPath Foundation application

OWA Widget is an [MIT-licensed](../../LICENSE) Windows tray calendar for on-premises Exchange. It provides meeting reminders, scheduling and invitation responses. The [project website](https://dmitrbrvsk.github.io/win-owa-widget/) includes a demo with fictional data. [GitHub Releases](https://github.com/dmitrbrvsk/win-owa-widget/releases) provides per-user NSIS installers for x64 and ARM64 and a portable x64 ZIP. The [Build workflow](../../.github/workflows/build.yml) publishes checksums and GitHub attestations. For [v1.13.0](https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.13.0), see the [successful release build](https://github.com/dmitrbrvsk/win-owa-widget/actions/runs/50679784401).

Before [applying](https://signpath.org/apply), check the [Foundation's terms](https://signpath.org/terms).

- Confirm the roles in the [Code signing policy](../../CODE_SIGNING.en.md) and MFA for all team members on GitHub and, when provisioned, SignPath.
- Verify that the website and latest release link to both policies after publication. Keep the absolute policy links in both release templates. Include a recent successful release build and verifiable project usage in the application.
- Review bundled component licenses and [third-party notices](../../THIRD_PARTY_NOTICES.txt). Confirm the scope of Electron and NSIS binaries with the Foundation. Keep the separate Node.js MCP adapter out of the initial request.
- Check the [privacy policy](../../PRIVACY.en.md) against the build submitted for signing. Version 1.13.0 enables background checks and Windows startup by default. For builds with first-run choices, verify that skipping the tour leaves both options off on a clean profile. Test both NSIS and portable builds.

After approval, configure verified builds, file metadata restrictions and manual approval for each request. Verify the signed files before generating WinGet hashes, checksums and attestations. Keep the unsigned warning until the first verified signed release.

## Build and recovery

Pull requests run **Build checks**. A push to master queues **Build**, which uses the same checks. PR bundles and screenshots expire after 7 days. Intermediate packages and the master bundle expire after 30 days. An existing published version skips the download and publication job.

The release job verifies the package set, then stages uploads in a draft. Rerunning the same commit resumes its GitHub Actions draft. A different commit or a manually created draft requires reviewing the target and files before confirming `republish` in a manual Build run. Do not select this option for an unrelated draft. An immutable published release cannot be replaced. Versions with a suffix such as `1.14.0-rc.1` are marked as prereleases and cannot become Latest.

Before syncing published descriptions, run `node scripts/release-notes.mjs --check-all`. The sync job runs only after both languages pass validation for every version.
