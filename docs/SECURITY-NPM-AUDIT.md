# npm dependency security review

Review date: 2026-12-19  
Repository: Music Master AI (Naruto334692/Drums)  
Scope: the lockfile audit reported 9 vulnerable package nodes: 1 low, 7 moderate, and 1 critical. These are dependency-tree findings, not nine independent application defects.

## Applied targeted remediations

| Package | Previous locked version | Pinned version | Reason |
|---|---:|---:|---|
| cross-spawn | 7.0.6 | 7.1.1 | Fixes the Windows command/argument injection advisories GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, and GHSA-w3gc-668g-rf8f. Version 7.1.1 is within the existing ^7.0.6 dependency range. |
| node-forge | 1.4.3 | 1.4.4 | Fixes the RSA multi-prime parsing/signature issue GHSA-w73w-hhm4-q25p; this is a patch release in the existing 1.x range. |
| terser | 5.51.2 | 5.51.3 | Fixes input-sourcemap sourcesContent leakage GHSA-6jpm-p5cq-9q44; this is a patch release in the existing 5.x range. |
| css-select / css-what | 5.2.2 / 6.2.2 | 7.0.0 / 8.1.0 | Addresses the three css-what advisories GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, and GHSA-9j36-46c5-8qff. The react-native-svg custom XML adapter is patched during postinstall for the css-select 7 adapter contract; a runtime selector compatibility check is run in CI. |

The overrides are scoped to the packages that need them. The SVG compatibility patch is fail-closed: it checks the installed SVG package version and expected source blocks and stops installation rather than guessing if upstream code changes.

## Expo / minimatch finding retained as a documented exception

The remaining minimatch finding is reached through expo -> @expo/fingerprint -> minimatch. Expo maintainers state in [Expo issue #52735](https://github.com/expo/expo/issues/52735) that these CVEs are not exploitable in Expo's usage: patterns are local project/fingerprint configuration, not attacker-controlled app runtime input. The maintainer also explicitly retained minimatch@^10 in @expo/fingerprint because changing it would introduce breaking API changes. The fingerprint implementation uses the Minimatch class and its pattern, negate, and match() behavior.

For that reason this project does **not** force minimatch@11 onto Expo's tooling without compatibility proof. The CI audit gate permits only the known Expo/@expo/fingerprint/minimatch moderate finding and fails on any new package finding or any high/critical finding. Revisit this exception when Expo ships a compatible SDK 58 patch that removes or safely updates the dependency.

## Validation required before merging

1. Rebuild the lockfile from the reviewed overrides and run npm ci.
2. Run the SVG selector compatibility test, TypeScript checks, DAW/audio regression checks, and Android release build.
3. Review the final npm audit --json output. Any remaining finding other than the documented Expo/minimatch exception blocks this change.
4. Physical Android/iOS device playback tests remain separate and are not represented by CI.

References:
- [cross-spawn GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f)
- [node-forge GHSA-w73w-hhm4-q25p](https://github.com/advisories/GHSA-w73w-hhm4-q25p)
- [terser GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44)
- [css-what GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4)
- [css-what GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942)
- [css-what GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff)
