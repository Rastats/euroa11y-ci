# EuroA11y CI

Zero-SaaS accessibility gate, GitHub Action, regression baseline ratchet, and report exporter for European web teams.

The European Accessibility Act has applied to covered consumer services across Europe since 28 June 2025. Most accessibility tools either fail at once on legacy debt or send URLs to a paid cloud service. **EuroA11y CI** runs locally and inside GitHub Actions with no account, no telemetry, and no browser downloads. It automatically reuses installed Chrome, Chromium, or Edge on Linux, macOS, and Windows.

## Key Features

- **Local static scanning**: serves any built folder such as `dist` or `_site` on loopback and discovers routes automatically.
- **Automated accessibility engine**: runs `axe-core` for Web Content Accessibility Guidelines 2.2 Level AA plus custom checks for headings, focus rings, and viewport zoom.
- **European standards mapping**: links each finding to European Standard 301 549, French RGAA 4.1.2, and German BITV 2.0 via modular packs in [`standards/`](standards/).
- **Regression baseline ratchet**: adopt checks on legacy sites today so pipelines pass on existing debt and fail only on new regressions.
- **GitHub Security and Pull Requests**: writes standard security reports for code scanning and posts a single self-updating summary comment on pull requests.

## Quickstart — GitHub Actions

```yaml
name: Accessibility
on: [pull_request]

permissions:
  contents: read
  pull-requests: write
  security-events: write

jobs:
  a11y:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci && npm run build

      - name: Run EuroA11y CI
        uses: Rastats/euroa11y-ci@v1
        with:
          dir: dist
          standards: en-301-549,rgaa-4.1.2
          baseline: .euroa11y-baseline.json
          sarif-file: euroa11y.sarif
          comment-pr: "true"

      - name: Upload SARIF to GitHub Security
        if: always()
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: euroa11y.sarif
```

## Framework workflows

Copy one of these examples to `.github/workflows/accessibility.yml` in the
site repository. Each assumes an npm lockfile, a `build` script and a static
HTML export. Adjust `dir` if you changed the framework's output directory.

| Framework | Build output | Workflow |
| --- | --- | --- |
| Astro | `dist` | [astro.yml](examples/astro.yml) |
| Next.js (set `output: 'export'` in the Next config) | `out` | [nextjs.yml](examples/nextjs.yml) |
| Vite | `dist` | [vite.yml](examples/vite.yml) |
| Eleventy | `_site` | [eleventy.yml](examples/eleventy.yml) |

First build a reviewed version of the site. From the project root, run the
following once (replace `dist` with the directory above), inspect the baseline
and commit it alongside the workflow:

```sh
npx euroa11y-ci scan --dir dist --update-baseline .euroa11y-baseline.json
```

The workflows **compare** with the committed baseline rather than updating it.
A new regression fails the job but the upload step still runs if the scan
reported a SARIF file. If code scanning isn't available, remove the upload
step and the `security-events` permission. The comparison still runs.

## Quickstart — Command Line

```bash
# Scan a built static site across desktop and mobile
npx euroa11y-ci scan --dir dist --standards en-301-549,rgaa-4.1.2 --mobile

# Record a baseline on a legacy codebase, then block only new regressions
npx euroa11y-ci scan --dir dist --update-baseline .euroa11y-baseline.json
npx euroa11y-ci scan --dir dist --baseline .euroa11y-baseline.json

# Scan live pages and export a GitHub Security report
npx euroa11y-ci scan https://example.com --standards all --sarif euroa11y.sarif

# Check offline whether the European Accessibility Act covers your service
npx euroa11y-ci eaa --sector e_commerce --eu-consumers --employees 15 --turnover 3000000

# List bundled European standard packs
npx euroa11y-ci standards
```

## Exit Codes

| Code | Meaning |
|---|---|
| `0` | Pass, no new regressions against baseline, or baseline updated |
| `1` | Violations found in standard mode |
| `2` | New regressions found against baseline |
| `3` | Runtime error such as missing browser, empty folder, server error, or blocked host |

## European Standards Packs

| Pack ID | Region | Criteria |
|---|---|---:|
| `en-301-549` | European Union — Clause 9 Web | 50 |
| `rgaa-4.1.2` | France — RGAA 4.1.2 | 106 |
| `bitv-2.0` | Germany — BITV 2.0 | 36 |

Want your country standard included? Add one data file inside `standards/` for Italy, Spain, the Netherlands, Sweden, Poland, Belgium, Austria, or the United Kingdom. Run `npm run validate:standards` to verify your pack, then follow [CONTRIBUTING.md](CONTRIBUTING.md).

## Security and Limits

- **Zero telemetry**: every check executes locally inside a headless browser with `axe-core` bundled offline.
- **Local network guard**: live scans block loopback and private network addresses unless `--allow-localhost` is passed explicitly.
- **No false passes**: empty folders, server errors, non-web files, and bot walls always return exit code `3`.
- **Honest scope**: automated tools catch only part of real accessibility barriers. A green build prevents regressions and never replaces a manual keyboard and screen-reader audit.

## Related Project and License

- Remote assistant connector: [EuroA11y](https://euroa11y.com/).
- Licensed under the MIT License — see [LICENSE](LICENSE).
