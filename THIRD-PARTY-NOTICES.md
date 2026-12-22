# Third-Party Notices & Compliance Notes

TerAI itself is released under the [MIT License](LICENSE) (Copyright © 2026 Galaxib).
This file summarizes the third-party components involved in the project and in the installers built from it, so that their licenses stay intact when you share or publish the app. It is a friendly notice, not legal advice — when in doubt, keep the original license texts and package metadata with any binary you distribute.

## Bundled in distributed installers

The NSIS installer built with `npm run tauri build` (after `npm run payload`) bundles the TerAI app together with the following runtime components:

| Component | Version | License | Copyright / Source | License text in this repo |
|---|---|---|---|---|
| **pi coding agent** (`@earendil-works/pi-coding-agent`) | 1.10.0 | MIT | Copyright (c) 2026 Earendil Inc. — https://github.com/earendil-works/pi | [`licenses/pi-coding-agent-LICENSE.txt`](licenses/pi-coding-agent-LICENSE.txt) |
| **Node.js** runtime (`node.exe`) | 22.x standalone build from the pi managed install | MIT, plus bundled third-party components listed inside the Node.js license file | Copyright Node.js contributors and respective third parties — https://nodejs.org | [`licenses/Node.js-LICENSE.txt`](licenses/Node.js-LICENSE.txt) |
| **pi-claude-rewind** (`Wcowin/pi-claude-rewind`) | 0.1.2 | MIT | Copyright (c) 2026 Wcowin — https://github.com/Wcowin/pi-claude-rewind | [`licenses/pi-claude-rewind-LICENSE.txt`](licenses/pi-claude-rewind-LICENSE.txt) |

The Node.js license file is a single document that includes the MIT license for Node.js **and** the licenses of the third-party libraries bundled inside the official Node.js binary — keep it together with the Node runtime when redistributing.

`pi-claude-rewind` is embedded into the TerAI executable and written to `%APPDATA%\com.terai.app\extensions\claude-rewind\` at startup so pi loads it automatically via `-e` (no separate install needed). TerAI adds a small MIT bridge command (`terai-rewind-to`) on top of the upstream extension; its MIT license text is preserved there too.

If you build a newer release, update the versions above and copy the current license files for pi and Node.js into `licenses/` before sharing the installer.

## Direct open-source dependencies (source repository)

TerAI's source depends on these packages; compiled builds of the app also contain code from them and from their transitive dependencies. Each remains under its own license.

### JavaScript / npm

| Package | Version | License |
|---|---|---|
| `@lucide/svelte` | 1.93.0 | ISC |
| `@tauri-apps/api` | 2.13.0 | Apache-2.0 OR MIT |
| `@tauri-apps/plugin-dialog` | 2.9.0 | MIT OR Apache-2.0 |
| `@tauri-apps/plugin-process` | 2.4.0 | MIT OR Apache-2.0 |
| `@tauri-apps/plugin-updater` | 2.14.1 | MIT OR Apache-2.0 |
| `highlight.js` | 11.13.0 | BSD-3-Clause |
| `markdown-it` | 15.1.0 | MIT |
| `svelte` | 5.61.1 | MIT |
| `vite` | 8.4.4 | MIT |
| `@sveltejs/vite-plugin-svelte` | 7.3.3 | MIT |
| `typescript` | 7.0.2 | Apache-2.0 |
| `@tauri-apps/cli` | 2.13.1 | Apache-2.0 OR MIT |
| `@types/markdown-it` | 14.2.0 | MIT |

### Rust / Tauri (see `src-tauri/Cargo.lock` for the full dependency graph)

| Crate | Version | License |
|---|---|---|
| `tauri` | 2.13.1 | Apache-2.0 OR MIT |
| `tauri-plugin-dialog` | 2.9.0 | MIT OR Apache-2.0 |
| `tauri-plugin-process` | 2.4.0 | MIT OR Apache-2.0 |
| `tauri-plugin-updater` | 2.14.1 | MIT OR Apache-2.0 |
| `serde`, `serde_json` | (see Cargo.lock) | MIT OR Apache-2.0 |
| other Rust crates | (see Cargo.lock) | their respective MIT / Apache-2.0 / BSD-style licenses |

All other transitive npm and Rust packages are used under their respective licenses; the full resolved versions are pinned in `package-lock.json` and `src-tauri/Cargo.lock`.

## Trademarks & non-affiliation

- **Discord** is a trademark (and service) of Discord Inc. TerAI merely borrows a similar direct-message layout for a personal side project. It is **not affiliated with, endorsed by, or sponsored by Discord Inc.**
- **pi** is a project of Earendil Inc. / its authors. TerAI is an independent community-style hobby wrapper around the pi CLI and is **not affiliated with, endorsed by, or sponsored by Earendil Inc.**
- TerAI does not include or resell any AI model or provider service; model access, accounts, API keys, and terms of service are between you and whichever provider you sign in to through pi.
- All other product names, logos, and brands are property of their respective owners.

## No warranty & limitation of liability

TerAI and everything in this repository are provided **"as is", without warranty of any kind**, express or implied, including but not limited to the warranties of merchantability, fitness for a particular purpose, and non-infringement. To the maximum extent permitted by applicable law, the authors and contributors are not liable for any claim, damages, or other liability arising from the software or its use. See [`LICENSE`](LICENSE) for the full MIT terms.

## Safety, privacy & AI disclaimers

- **Agent capability:** pi can execute shell commands, edit files, and access network resources with the permissions of the Windows user running TerAI. Review prompts, tool calls, and outputs before trusting them; use backups and version control; don't run untrusted instructions; don't expose TerAI/pi to untrusted users on a machine with sensitive access.
- **AI output:** Large-language-model output can be wrong, biased, outdated, or insecure. You are responsible for verifying and deciding what to run, ship, or publish.
- **No telemetry:** TerAI itself has no analytics, tracking, or remote telemetry. It talks to pi locally; your prompts, attachments, and agent context are sent to the model provider you configured through pi, and pi stores credentials/sessions under `~/.pi/agent` on your machine. Review the installer / helper scripts (`src-tauri/pi-payload/scripts/*.ps1`) — they only install local runtimes and launch pi's sign-in flow.
- **Updates:** the in-app updater verifies a signed manifest and signed installer before installing; only update from feeds you trust and keep the updater private signing key secret.
- **Accounts & credentials:** never commit `auth.json`, API keys, session transcripts (`*.jsonl`), or the updater private key. The repository's `.gitignore` excludes them by default.

## Sharing / redistribution checklist

If you hand out an installer or post a release:

1. Include [`LICENSE`](LICENSE) and this `THIRD-PARTY-NOTICES.md` with the release assets.
2. Include the `licenses/` folder (pi MIT license, Node.js license + third-party notices, pi-claude-rewind MIT license).
3. Don't strip the `pi-payload/scripts/` helper files from the installer; keep `TAURI_SIGNING_PRIVATE_KEY` private and out of any archive you publish.
4. Verify the versions of pi and Node listed above still match what your `npm run payload` bundled, and update this file if they changed.
