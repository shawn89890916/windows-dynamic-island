# Windows: build the signed candidate once

Use **Signed candidate and release** on a reviewed `release-candidate/*` branch. Keep the active release workflow unchanged for versions already underway.

1. Set the repository Actions secret `ISLAND_CANDIDATE_ARTIFACT_KEY` to an independently generated 32-byte hex value. Keep it separate from the updater signing key. This repository is public: only AES-GCM-encrypted candidate files are uploaded as Actions artifacts.
2. Dispatch with the exact stable version in `package.json`. Leave **publish** off for a dry run. The workflow checks source once, builds NSIS and MSI once, verifies both updater signatures, and saves their hashes with the exact source SHA.
3. The Windows job decrypts, verifies and actually installs that same NSIS on a clean runner. This confirms installation and WebView2 startup, not feature-specific behavior: still run the release's feature checks on the same signed candidate. If the Windows runner fails, rerun failed jobs. If a new run is needed, enter the original **reuse_build_run** ID on the same commit and version. A different commit must rebuild. Candidate artifacts expire in fourteen days.
4. With **publish** enabled and acceptance green, the last job verifies the accepted digest and both signatures, uploads the exact files to a draft, re-downloads and re-verifies them, and only then makes the draft public. It refuses to replace an existing version or publish below the latest stable. A failed draft attempt stays private for review; do not overwrite it automatically.
5. Mirror the verified public assets and signed update feed to the official download domain, then verify what the in-app updater serves. This workflow handles the Windows application release. Scoped marketplace plugin publication and the website mirror keep their existing checks; this workflow does not write the marketplace catalog.

Only workflow runs explicitly dispatched on `release-candidate/*` can sign. Ordinary PR checks remain intact. A push to a release-candidate branch skips the duplicate ordinary Check pipeline; the signed candidate itself runs the checks.
