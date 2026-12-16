# Coopanion native dock

This release keeps the stock renderer, animations, wardrobe and chat. The Island host does not read the existing standalone app’s account, keys, chat history or settings.

The portable base is the unmodified, SHA-256-pinned [0.9.58 Coopanion release archive](https://github.com/shawn89890916/windows-dynamic-island/releases/tag/v0.9.58). Use the corresponding source archive Coopanion-Island-0.9.58-Source.zip there. The changed source files are in src-tauri/coopanion-runtime/, with their upstream AGPL license. Replace the matching files in packages/cortico-world-desktop-pet when reproducing the modified source. The signed host applies these same source files only to the verified base, then verifies the complete resulting runtime tree.

Existing verified 0.9.58 desktop-pet runtimes update from disk without downloading that archive again. The adjacent profile is not touched. Standalone Coopanion remains independent. The local-skins option reads only a matching local figure from its sandboxed loader; the restricted whale and kitten textures are not redistributed.

Install and start remain separate choices. Hosted chat credentials are not part of any package.
