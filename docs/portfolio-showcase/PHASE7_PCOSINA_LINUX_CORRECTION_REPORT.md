# PCOSina — Phase 7 Linux correction report (`LC7-03P`)

Date: 2026-12-08, Asia/Manila. Workspace: `C:\Users\salva\orca\workspaces\PCOSina\showcase-standardization` (`slvcn-jsh/showcase-standardization` at `16750e8ecb2d965b98ae64ae5a8f7e5eb652ad45`, modified uncommitted working tree).

Authoritative basis: `C:\Users\salva\orca\workspaces\joshua-portfolio\portfolio-v2\docs\portfolio-v2-phase7\LINUX_CORRECTION_HANDOFF.md` (`LC7-03P` scope only).

**Disposition:** Producer cross-platform input digest consistency (`LC7-03P`) is implemented and verified across Windows and isolated Docker Linux `ext4` (`core.autocrlf=false` and `core.autocrlf=true`). A validated replacement canonical package is delivered at `output/phase6/pcosina-canonical-public-v2/` (with matching repeat export at `output/phase6/pcosina-canonical-public-v2-repeat/`). **Ecosystem gates `P7-LINUX` and `P7-LINK` remain `OPEN / UNVERIFIED / RELEASE-BLOCKING` (and ecosystem `FAIL`) until coordinated Portfolio consumer intake and final cross-repository review complete.**

## 1. Root cause and scoped capsule correction

The prior Phase 6 canonical package (`pcosina-canonical-public-v1`) had `75` non-historical text files checked out on Windows with `CRLF` while Linux cloned clean `16750e8` blobs with `LF`, causing `scripts/pcosina_showcase.py verify --check-producer-inputs` to fail on Linux (`changesSha256` mismatch: Linux `0b89433b...` vs Windows `edc1b0f9...`).

No blanket repository-wide EOL renormalization was performed, and no EOL normalization was added to hashing or verification. Instead, `.gitattributes` and raw disk bytes were aligned strictly on the declared **135-input producer capsule** (`scripts/pcosina_showcase.py:input_paths()`):

| Capsule class | Count | `.gitattributes` policy | Raw byte state |
|---|---:|---|---|
| Non-historical text inputs | 82 | `text eol=lf` | Raw UTF-8/ASCII `LF` without BOM (`74` files + `.gitattributes` materialized from `CRLF` to `LF`; `7` already `LF`; `71` unchanged tracked files remain byte-identical to `16750e8` blobs with zero diff in `git diff --name-only`, though `git status` shows stat-dirty `M` on Windows until an authorized index refresh/checkpoint because index stat entries still hold the pre-correction `CRLF` sizes) |
| Binary media & UI image assets | 50 | `binary` | Unchanged raw binary (`pcosina-avp.mp4`, `poster.jpg`, `pcosina-plan.webp`, `pcosina-grocery.webp`, plus `46` `web/public/images/*.png`) |
| Historical raw-byte originals | 3 | `-text` (`showcase/inputs/historical/*`) | Immutable `CRLF` bytes preserved verbatim (`media-manifest.json` `3480` B, `overview.html` `2760` B, `preview-verification.json` `3820` B) |

Non-capsule tracked files (`1,371` files excluding baseline `*.pdf`/`*.docx`/`*.xlsx`) remain `unspecified` in `git check-attr`.

### Incorporated producer script and regression updates

- `.gitattributes`: Scoped rules covering the exact `135` capsule paths (preserving baseline `*.pdf`/`*.docx`/`*.xlsx` `binary` rules and `showcase/inputs/historical/* -text`), stored as `LF`.
- `scripts/pcosina_showcase.py`: Enforces historical raw-byte immutability in `build_payloads()` (`Historical input changed`) and standalone `verify()` (`Historical input identity mismatch`) against `verification.json`'s `historical.retainedInputs`, with zero EOL normalization during hashing or validation and unchanged `GATES`.
- `scripts/test_pcosina_showcase.py`: Added `test_capsule_gitattributes_and_raw_eol_policy_are_explicit_and_scoped` and `test_raw_input_eol_drift_is_rejected_without_normalization`.

## 2. Package identity transition (`v1` -> `v2`)

Use only **`output/phase6/pcosina-canonical-public-v2/`** for coordinated Portfolio intake (matching repeat export: `output/phase6/pcosina-canonical-public-v2-repeat/`). Supersedes `output/phase6/pcosina-canonical-public-v1/`.

| Field | Prior accepted (`v1`) | Replacement (`v2`) | Status |
|---|---|---|---|
| Manifest path | `output/phase6/pcosina-canonical-public-v1/manifest.json` | `output/phase6/pcosina-canonical-public-v2/manifest.json` | Updated |
| Manifest raw bytes | `27800` | `27799` | Updated |
| Manifest raw SHA-256 | `5b8dca73bcba18f0cb349497b8df825f08f5ee8fb62fda52c250865ce8ffdd01` | `9155b77ee12b060b25d28b7b93649efb3f4cb2a718779395e6064cc31b41e609` | Updated |
| Source-input `changesSha256` | `edc1b0f9641ba21d9992614f50d4a3d4140b9caa6c21e369bea2d6b80ebfaa93` | `ab8dfd4a2c1edc3d39d2eb338b7c6a2f3ec6b479901c5eb41f12d7ba5fe51df1` | Updated |
| Payload / regular-file / input count | `9` / `11` / `135` | `9` / `11` / `135` | Preserved |
| Baseline / workingTree / sourcePublic | `16750e8ecb2d965b98ae64ae5a8f7e5eb652ad45` / `modified` / `true` | `16750e8ecb2d965b98ae64ae5a8f7e5eb652ad45` / `modified` / `true` | Preserved |

### All nine fixed portfolio mappings in `v2` (`transform: none`)

| Role | Package source | Portfolio destination | Raw bytes | Raw SHA-256 | `v1` -> `v2` |
|---|---|---|---:|---|---|
| `screenshot-grocery` | `captures/pcosina-grocery.webp` | `/images/pcosina-grocery.webp` | 107414 | `0f0f2ec8c5c5abe7c3f9db77d717dd1d649e239f1694a3ac7ff3eedd1c1575fd` | Unchanged |
| `screenshot-plan` | `captures/pcosina-plan.webp` | `/images/pcosina-plan.webp` | 105886 | `f8dfbf9e46981930b3b332b1b5c36b9288ff5c9a12fccd57400fe14434d33ae4` | Unchanged |
| `verification` | `evidence/verification.json` | `/evidence/pcosina-preview-verification.json` | 5660 | `1bed78ad0bd32937006436da2f525c46451d00e2e8925c3aa6fc32ed516fc105` | Updated (`1487785b...` -> `1bed78ad...`) |
| `metadata` | `media/metadata.json` | `/demos/pcosina/media/metadata.json` | 12188 | `63789c9ddb42495111983817e4da9d5a8c4f0c433fa820639b5fe770074e4b2e` | Unchanged |
| `stylesheet` | `media/overview.css` | `/demos/pcosina/media/overview.css` | 459 | `f10148d103a947648e8fde09f9617168c87fbd11637290d6332028b9d64a06f3` | Unchanged |
| `avp` | `media/pcosina-avp.mp4` | `/demos/pcosina/media/pcosina-avp.mp4` | 22880746 | `91628c96aa34ac711e623d28ca70a8a0b534d2dd001b71e61999bd313f2683e3` | Unchanged |
| `poster` | `media/poster.jpg` | `/demos/pcosina/media/poster.jpg` | 170708 | `481d96b59aef83587b94ae8116d9ec08ab35ad0d2d96ec7450754caf1b6ea86a` | Unchanged |
| `captions` | `media/walkthrough.vtt` | `/demos/pcosina/media/walkthrough.vtt` | 3697 | `bc09bb0c849fa84903c79cfbe3952146a11925862758e1d2d939fadc59eb371a` | Unchanged |
| `transcript` | `transcript.html` | `/demos/pcosina/transcript.html` | 6477 | `d1861145a57b7dfa8506544f93615587712c50d4cf5c939be51e9498c4ea66a5` | Unchanged |

`README.md` (`1459` B, `785c9839ef0a63d5455117f52815eccafeed424b1fb6dbb992e94bdcc4688512`) is unchanged.

## 3. Verification results (Windows & isolated Docker Linux ext4)

### Windows host checks

| Check | Result |
|---|---|
| `python -B scripts/pcosina_showcase.py export output/phase6/pcosina-canonical-public-v2` and `...-repeat` | Exit 0; `11/11` raw files byte-identical (`manifest.json` `27799` B `9155b77e...`, `changesSha256` `ab8dfd4a...`) |
| `python -B scripts/pcosina_showcase.py verify output/phase6/pcosina-canonical-public-v2 --check-producer-inputs` | Exit 0; `9` payloads, `135` source inputs |
| `python -B -m unittest discover -s scripts -p test_pcosina_showcase.py -v` | Exit 0; `21` ran (`19` passed, `2` skipped: `WinError 1314` dir/regular-file symlinks); Windows junction test + new scoped EOL/drift regressions passed |
| `python -B -m unittest discover -s scripts -p test_prepare_portfolio_hosting.py -v` | Exit 0; `3` methods ran (ordering + root/nested junctions passed; `2` symlink subcases skipped with `WinError 1314`) |
| `npm --prefix web test -- --run` | Exit 0; `92 passed in 16 files` |
| `npm --prefix web run build` | Exit 0; `design:check`, `tsc --noEmit`, and Vite production build passed |
| `python -m pytest backend/tests/test_meal_planner.py backend/tests/test_app_check_enforcement.py backend/tests/test_portfolio_swap.py backend/tests/test_planner_response_contract.py backend/tests/test_no_safe_plan_contract.py -q -o cache_dir=output/phase6/pytest-cache` | Exit 0; `159 passed` |
| `git diff --check` | Exit 0 |

### Isolated Docker Linux ext4 checks (`p7-lc703p-pcosina`, removed after run)

Environment: `node:22-bookworm-slim` (`--memory=2560m`), named ext4 volume `p7-lc703p-pcosina-work` (`/work`, `/dev/sdd ext4`), read-only host mounts (`/ro/git/pcosina`, `/ro/wt/pcosina`). Recorded versions: `Linux 6.18.33.2-microsoft-standard-WSL2 x86_64`, `Node v22.23.5`, `Python 3.11.2`, `git version 2.39.5`. Verified ext4 case-sensitive distinct inodes and regular-file symlink support.

| Check | Result |
|---|---|
| **Test A (detached `16750e8` + dirty-only overlay):** `python3 -B scripts/pcosina_showcase.py verify /work/win-pkg/pcosina-canonical-public-v2 --check-producer-inputs` | Exit 0; Windows `v2` package validated identically against Linux checkout (`changesSha256` `ab8dfd4a...`) |
| **Test A repeat export (`pcosina-linux-r1` / `pcosina-linux-r2`)** | Exit 0; `11/11` files byte-identical to each other and to Windows `pcosina-canonical-public-v2` |
| **Test A producer suite (`test_pcosina_showcase.py`)** | Exit 0; `21` ran, **`20` passed** (including `test_regular_source_symlink_is_rejected_and_target_preserved`, `test_output_directory_symlink_is_rejected_with_sentinel_preserved`, and new EOL/drift regressions), `1` expected Windows-only junction skip |
| **Test A hosting suite (`test_prepare_portfolio_hosting.py`)** | Exit 0; `3` ran, **`2` passed** (including root/nested symlink sentinel tests), `1` expected Windows-only junction skip |
| **Test B (candidate storage & dual-mode fresh checkout):** `git ls-files --eol` & `git check-attr` | `82` `i/lf w/lf attr/text eol=lf`, `50` `i/-text w/-text attr/-text` (`binary: set`), `3` `i/crlf w/crlf attr/-text`; `git cat-file -p HEAD:<path>` confirmed exact CRLF bytes for all `3` historical inputs |
| **Test B dual-mode parity (`core.autocrlf=false` vs `core.autocrlf=true` vs Windows host)** | **`135/135` capsule inputs byte-identical (`0` diffs)** |

Cleanup: removed `p7-lc703p-pcosina` and `p7-lc703p-pcosina-work`; existing `resolveops-db-1`, `procura-starter-postgres-1`, `resolveops_pgdata`, and `procura-starter_procura_pgdata` remain untouched.

Evidence artifacts (ignored under `output/phase6/`): `lc7-03p-before-inventory.json`, `lc7-03p-after-inventory.json`, `lc7-03p-docker-results.json`.

## 4. Checkpoint staging note & preserved boundaries

- **Future authorized commit checkpoint:** `.gitignore` line 14 contains an unanchored `captures/` pattern, which matches `showcase/inputs/captures/*.webp`. Any future authorized commit must stage those two files explicitly with `git add -f showcase/inputs/captures/pcosina-grocery.webp showcase/inputs/captures/pcosina-plan.webp` alongside `git add --renormalize` for the capsule so Git stores exact `LF` / `binary` / historical `CRLF` blobs.
- **Preservation:** `C:\Users\salva\orca\workspaces\PCOSina\pleco` remains untouched (`23/23` exact raw SHA-256 matches against `output/phase6/pleco-preservation.json`). Portfolio V2, FocusLoop, FreshKeep, Barion, ResolveOps, and Procura were not modified. No commits, pushes, merges, or deployments were performed.
- **Open ecosystem & PCOSina release conditions:** `P7-LINUX` and `P7-LINK` stay **`OPEN / UNVERIFIED / RELEASE-BLOCKING`** (and ecosystem `FAIL`) pending coordinated Portfolio V2 intake (`scripts/import-pcosina-showcase.mjs`) of `pcosina-canonical-public-v2` and final cross-repo Linux verification. `P5-L01`, FocusLoop WebKit transcript limitation, PCOSina media component rights clearance, independent listening/sound audit, owner individual-role confirmation, and hosted authenticated 21-slot planning/swap verification (`PCOSINA_PREVIEW_URL`) remain unchanged and open.
