# Security & Responsible Use

TerAI is a **hobby side project** — there is no security team, bug bounty, or guaranteed response time. Still, if you spot something that could hurt people who use it, please report it kindly.

## What TerAI does (and what that means for you)

- TerAI is a local desktop front-end for the **pi** coding agent. pi runs commands, edits files, and uses the network with **your Windows user's permissions**.
- The app does not ship any AI model; prompts and files you send go to whatever model provider you configured through pi, under that provider's terms and privacy policy.
- TerAI itself has no analytics or telemetry, and does not send data anywhere except to its local pi process and (when you ask it to check for updates) the update feed you configure.
- Credentials, pi settings, and conversation transcripts are managed by pi under `%USERPROFILE%\.pi\agent` (including `auth.json`). TerAI's own settings/theme live in the app's webview storage.
- Never commit `auth.json`, API keys, session files (`*.jsonl`), or the updater signing private key to this repository. `.gitignore` already excludes the common ones.

## Safe-use tips

1. Treat the agent like a capable, overconfident intern: review what it wants to run, keep backups, and work in version control.
2. Only download builds from the project's official GitHub Releases / the feed you configured yourself. Updates are signature-verified, but the feed URL in Settings is user-controlled — only point it at sources you trust.
3. Keep the updater private key (`~/.tauri/terai-updater.key`) secret and backed up. If it leaks, anyone can sign an update for your existing installs.
4. The bundled installer runs PowerShell helper scripts (`pi-payload/scripts/setup-pi.ps1` and `pi-login.ps1`) to install pi/Node if missing and to launch `pi auth login`; they are plain text in the repo so you can read exactly what they do.
5. Don't expose a PC running TerAI/pi to untrusted remote users — the agent has shell access as your user.

## Reporting a problem

- For ordinary bugs, open a GitHub issue.
- For something security-sensitive, prefer GitHub's private vulnerability reporting on the repository if enabled, or contact the maintainer ([@Galaxib](https://github.com/Galaxib)) privately rather than posting exploit details publicly.
- Please include steps to reproduce, the app/pi versions, and what you expected vs. saw — and don't attach your `auth.json`, tokens, or private conversations.

## Updates to this policy

This is a one-person hobby project; this note may change as the project grows. The [MIT License](LICENSE) remains the legal agreement, including its warranty disclaimer and limitation of liability.
