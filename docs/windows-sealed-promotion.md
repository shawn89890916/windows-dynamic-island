# Sealed Windows promotion

Use the read-only signed candidate workflow, not the historical automatic publisher. For 0.9.75 the only candidate branch is review/island-photo-parity-0975. The historic publisher excludes the exact tag and rejects that review branch; direct publishing of source versions 0.9.74 and later is blocked even if a dispatch uses a different ref name.

## Preflight

1. Verify the full SHA directly from the candidate workflow. Require a successful Check and the complete signed run at that same SHA, including all Pet lifecycle scenarios, exact installed photo wardrobe, signed installer receipts, and the localized native update.
2. Verify that the target code includes the old-workflow interlock and the source's exact standalone parity lock. The candidate parity step must still agree with the current public Windows standalone tag. If standalone advances, preserve the reviewed package and queue a new candidate with a new pin, resource fingerprints, and native validation. Do not silently replace assets after acceptance.
3. Check remotely that no existing tag, draft, or public release would be replaced. If one exists, stop unless the tag points to the exact accepted SHA and the draft belongs to this promotion. Do not force tags or overwrite assets.
4. Open only the sealed artifact from that successful run with authorized release access. Verify the contained source SHA, version, file set, and Tauri updater signatures against the release manifest. Compare the acceptance receipt. Keep test fixtures, unsealed PR artifacts, keys, and temporary QA files off the release.

## Promotion

- Use one authorized promoter. Reserve the exact accepted SHA through the ordinary tag API once; if a competing actor has already reserved it, recheck remotely and stop on any mismatch.
- Stage all verified assets including both Windows installer variants and their updater artifacts in a single draft. Ensure the previous stable continues being served while this draft exists.
- Verify the full draft asset names, sizes, shas and updater URLs before changing its visibility. Do not publish if verification fails. Publish the completed draft once, then confirm GitHub Latest, both installers, the updater endpoints and SHA-256 values with public unauthenticated requests.
- Website/changelog deployment is separate. Use the just-verified public version; site deployment is never a substitute for installer acceptance.
