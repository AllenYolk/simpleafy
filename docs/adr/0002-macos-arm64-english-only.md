# 0002 — Support Apple silicon Macs and English

Build and test the desktop app for `aarch64-apple-darwin`. English is the only supported interface language and the source for translation types. The other catalogs had diverged from the UI.

We keep inherited Windows and Linux source where removing it would make upstream fixes harder to apply. Those paths carry no support or testing commitment. Keep local packaging independent of a release pipeline or in-app updater. See the [packaging guide](../development.md#releasing).
