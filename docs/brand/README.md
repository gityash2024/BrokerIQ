# BrokerIQ brand assets

The user's 4 December 2026 supplied house/chart/orange-swoosh identity supersedes the earlier house/sun icon. Keep the purple, indigo, lavender and saffron palette.

- `brokeriq-approved-reference.png`: the supplied reference, retained unchanged.
- `brokeriq-app-icon-master.png`: clean ImageGen app-icon adaptation of that reference. It is a generated derivative, not a claim of pixel-identical extraction.
- `assets.json`: source/output hashes for shipped files.
- `../../ops/build-brand-assets.cjs`: deterministic size, crop and platform-container conversions from the single master. The shipped mark uses an exact crop of the supplied reference to preserve its pixels; the retained ImageGen derivative is not substituted for that exact mark. It generates Web/PWA/Apple icons, logo lockups and native launcher/splash/favicon assets. Android's status notification uses the required monochrome alpha variant.
- `brokeriq-launch-background.png`: ImageGen portrait background derived from the supplied palette.
- `../../apps/mobile/assets/splash.png`: the exact supplied emblem/wordmark crop composited onto that generated background with phone-safe margins. The original logo shape is not generatively redrawn.

The first transparent extraction had visible matte artifacts and was rejected; it is not a repository or release asset. Firm/customer logos and property imagery are user data and are not replaced. Historical release evidence remains historical. Refresh current public gallery/manual captures before final publication so they show the new brand.

For the user's exact-match request, all display variants now use a crop of the supplied reference emblem rather than the generated reinterpretation. The original window/bar/roof/swoosh geometry is preserved; only scale, platform padding and required notification monochrome conversion differ. The splash uses the supplied emblem and wordmark over the ImageGen background. Native app bars use the close mark crop so the adaptive launcher's safe padding does not shrink their visible icon.
