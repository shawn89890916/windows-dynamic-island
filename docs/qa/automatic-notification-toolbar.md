# Notification toolbar regression

Use an installed test build and a disposable notification source. No administrative account or production notification is required.

1. In each of **Dynamic** and **Windows** appearance styles, hover the compact island. Confirm the toolbar is visible, and note its usual position.
2. Move outside the island, then trigger a test Windows notification or reminder. Confirm the notification is readable and no toolbar buttons appear or reserve toolbar space. Move over the notice without deliberately opening another panel; the notification remains unobstructed.
3. Let the notification expire or dismiss it through its source. Hover again and confirm the toolbar returns in its usual position without forcing the island open.
4. Explicitly open a supported activity (for example, picture-in-picture return). Confirm its normal toolbar and keyboard navigation still work.
5. Repeat a notification and dismissal while moving the pointer across the island. Check there is no invisible button target, leftover gap, or stuck toolbar.

Both toolbar positions passed the Chromium renderer checks. Windows installed-build behaviour still requires direct acceptance; this note does not certify it.
