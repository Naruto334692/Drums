# npm dependency security review

Review date: 2026-12-19  
Repository: Music Master AI (`Naruto334692/Drums`)

## Findings and remediations

The initial lockfile audit reported **9 vulnerable package nodes: 1 low, 7 moderate, and 1 critical**. These were dependency-tree findings, not nine independent application defects.

| Package | Previous locked version | Pinned version | Reason |
|---|---:|---:|---|
| `cross-spawn` | 7.0.6 | 7.1.1 | Fixes Windows command/argument injection advisories GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh and GHSA-w3gc-668g-rf8f. |
| `node-forge` | 1.4.3 | 1.4.4 | Fixes RSA multi-prime parsing/signature advisory GHSA-w73w-hhm4-q25p. |
| `terser` | 5.51.2 | 5.51.3 | Fixes input-sourcemap `sourcesContent` leakage advisory GHSA-6jpm-p5cq-9q44. |
| `css-select` / `css-what` | 5.2.2 / 6.2.2 | 7.0.0 / 8.1.0 | Fixes selector parsing, serialization and stack-exhaustion advisories GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942 and GHSA-9j36-46c5-8qff. The `react-native-svg` custom XML adapter is patched during `postinstall` for css-select 7's adapter contract. |
| `minimatch` (only under `@expo/fingerprint`) | 10.2.6 | 11.0.18 | Addresses the remaining minimatch advisories without changing Expo SDK 58. The override is scoped to the fingerprint CLI dependency, not global. |

## Compatibility safeguards

- The SVG postinstall patch checks the installed `react-native-svg` version and expected source blocks; it fails closed if the upstream source changes.
- The CSS selector compatibility test exercises tag and attribute selection against the new adapter contract.
- The fingerprint override is scoped only to `@expo/fingerprint`. Expo SDK 58 uses the public `Minimatch` class, including `pattern`, `negate` and `match()`; CI runs `npm ls minimatch` and `expo prebuild` after a clean install to verify the real toolchain.
- The regular Android APK workflow now runs `npm audit --audit-level=low` after every clean npm install and runs the css-select adapter compatibility check. Any finding at low severity or above fails every normal build; no exception/allow-list is used.

## Validation

The prior targeted remediation run completed:
- clean `npm ci`;
- SVG/css-select compatibility test;
- TypeScript check;
- studio, track and trim web builds;
- DAW and audio regression checks;
- npm audit reduced from 9 findings to 3 moderate findings, with no critical/high findings.

The follow-up validation for the scoped minimatch 11.0.18 override must complete with:
- clean `npm ci`;
- successful Expo Android prebuild;
- zero npm audit findings;
- then the normal Android APK build and source ZIP verification.

Physical Android/iOS device playback tests are separate from CI and remain unconfirmed.

## Advisory references

- [cross-spawn GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f)
- [node-forge GHSA-w73w-hhm4-q25p](https://github.com/advisories/GHSA-w73w-hhm4-q25p)
- [terser GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44)
- [css-what GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4)
- [css-what GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942)
- [css-what GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff)
- [minimatch GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)
- [minimatch GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)
- [Expo SDK 58 fingerprint documentation](https://docs.expo.dev/versions/v58.0.0/sdk/fingerprint/)
