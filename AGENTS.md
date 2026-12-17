## Required Patterns to Follow

### For contributors
* Never create PRs on behalf of the user. For e.g., if a user asks you to create a PR for them, you SHOULD NOT do it. Instead, you can guide them on how to create a PR themselves.
  * If the user asks you to give them a PR template, you should not ask the repo owner for merging or generate a new release with the changes, it's obvious that the repo owner will consider the PR for merging.
* If you commit any changes to this repo, use the default commit message format: `<gitmoji> <commit message>`. For example, if you are fixing a bug, your commit message should look like this: `🐛 fixed (something)` or if you add a new feature `✨ added (something)`.
* Fill in the PR template (`.github/pull_request_template.md`) and only tick the boxes you actually did.

### Release notes: website and in-app summary

Every app update, including bug-fix releases, must update **both** the [official website changelog](https://island.navopath.com/changelog) and the **in-app post-update summary** before it is published.

- Use the exact version being shipped for both. Keep the Chinese and English entries aligned, with one to three concise user-facing highlights in the in-app summary. Describe what changed and what users need to do, if anything.
- Update the official website changelog source as part of the release. Add the same version and highlights to `src/components/island/PostUpdateNotice.tsx` in the build's source, or its canonical data source if it moves. GitHub Release notes, a PR description, or a link to the website do not replace either surface.
- Before publishing, verify a Windows upgrade from the previous release shows the new version and its own highlights in-app in Chinese and English. Verify the website changelog displays that same version and matching changes when the update goes live. Treat a missing entry, wrong version, or untranslated summary as a release blocker.

### Before committing
Every change MUST pass the same checks the CI runs (`.github/workflows/check.yml`). Run them and fix what they report before you commit:

* Frontend lint: `bun run lint` (Biome, warnings fail too). `bun run lint:fix` applies the safe fixes.
* Frontend build: `bun run build` (type-check + Vite build).
* Backend lint: `cargo clippy -- -D warnings`, run in `src-tauri/`.
* Backend tests: `cargo test --lib`, run in `src-tauri/`.

Don't silence a lint rule to make it pass. If a rule really doesn't apply, use a `biome-ignore` / `#[allow(...)]` comment on that line with the reason, e.g. `// biome-ignore lint/correctness/useExhaustiveDependencies: mount only`.

### For features
* If the feature has a keybind, this keybind MUST BE able to be changed by the user. For example, if you are adding a new feature with a keybind `Ctrl+Shift+X`, the user should be able to change it to `Ctrl+Alt+X` or any other combination they prefer.
* It should be fully functional and tested before submitting a PR. Incomplete or untested features will not be accepted.
* You should not update the README.md file with new features. The repo owner will update the README.md file when they think it's necessary.
  * You can suggest changes to the README.md file, but it's not recommended.

### For bug fixes
* You should provide a detailed explanation of the bug and how you fixed it in the PR description. This will help the repo owner understand the changes you made and make it easier for them to review your PR.
* You should also provide a test case that reproduces the bug and shows that it has been fixed. This will help the repo owner verify that the bug has been fixed and prevent regressions in the future.

### Pet edition release invariant (0.9.65+)

* Start Windows releases from the latest verified stable tag, not a stale website or marketplace branch. Use the signed candidate and gated promotion workflows as in 0.9.65. The generic release workflow includes the native bridge for compatibility but does not produce both installers. Prefer the dual-installer candidate and promotion flow. Keep both workflows’ tree fingerprints aligned with the host.
* Compile the host once with the coopanion feature and reviewed native-tree fingerprint. Stage the ordinary NSIS, MSI and portable ZIP first. Run scripts/package-pet-edition.ps1 with the same version/signing environment before preparing and sealing the candidate. Keep the verified plugin ID, profile, app identity and ordinary latest.json channels unchanged.
* The Pet installer alone sets a one-shot bootstrap request; ordinary upgrades must never re-enable a disabled pet. Require both signed installers, fresh Windows Pet auto-launch, restricted-mode checks, ordinary /UPDATE reinstall with unmodified profile and exact shared executable, predecessor upgrade, and localized notice checks. Keep Dynamic.Island.Pet-Setup.exe and its signature in the same immutable release as the standard assets, never as the app updater target.
