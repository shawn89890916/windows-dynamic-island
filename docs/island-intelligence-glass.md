# Island Intelligence — Glass Orb

The fragment shader in `src/modules/island-intelligence/referenceShader.ts` is the original, unchanged shader from [Neel Dedkawala's Siri animation](https://ios-siri-animation.vercel.app/), pinned at [801ac85](https://github.com/neeldedkawala/ios-siri-animation/tree/801ac85bc87f1446c25e85ad6258a7af43663797) ([MIT notice](third-party/ios-siri-animation-MIT.txt)). At integration time the deployed demo's `js/main.js` and the pinned source had identical SHA-256 `e41de9a3f19d9bcb0951af7da825b006e7000272639c691129832280089d8007`.

The adapter is a bounded transparent canvas, not a copy of the website. It crops to the orb at its original expanded geometry and preserves the shader's shape, optics and wave sequencing. A near-neutral palette is supplied through its existing uniforms so the core reads white, with only subtle warm and cool fringes, based on this [iPhone recording](https://cdn.macstories.net/images/uploads/2026/09/12/iphone-siri-orb-framed-1789217330629-0b5b7053b1.mp4). The host maps its existing listening/speaking audio and phase to uniforms, caps the render rate, and respects reduced motion. The main island shell, current expand/collapse motion and activation are unchanged. Previously saved Edge Glow preferences remain valid.

The shader can refract an app-supplied texture; Windows WebView does not see desktop pixels. In the native click-through overlay, the lower glass transmits the real desktop through alpha compositing instead of bending windows behind it. There is no desktop capture, no reference wallpaper distributed, and no added permission.

To verify on Windows, pair the candidate host with the versioned candidate plugin. Preview the effect, then check listening, thinking, and speaking. Confirm click-through, dismiss, mixed DPI, reduced motion, and the Edge Glow option. Confirm the main island and other notification layouts are unchanged.

Build the candidate plugin via `bun scripts/build-plugins.ts --only=com.island.island-intelligence`. Keep the public catalog on the currently published package until the new host and versioned, checksum-matched plugin are validated.
