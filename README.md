# TerAI

A tiny, cozy desktop chat wrapper for the **pi** coding agent — built for fun, on weekends, because chatting with an AI in a Discord-ish DM window is more fun than a terminal. 💬

> **Just a side project.** Made by [@Galaxib](https://github.com/Galaxib) · [github.com/Galaxib/terai](https://github.com/Galaxib/terai). TerAI is a personal hobby project, not a company, product, or startup. There is no team, roadmap, SLA, or support hotline. If it breaks, that's part of the charm — open an issue or tinker with it yourself. It is **not affiliated with, endorsed by, or sponsored by Discord, Earendil Inc./pi, or any AI model provider.**

## What it is

TerAI wraps the [pi](https://pi.dev) coding agent in a small native Windows desktop app (Tauri + Svelte) with a Discord-inspired DM look: avatars, a conversation list, tabbed chats, a composer, and slash-command options. Under the hood it simply runs `pi --mode rpc` in a folder you pick and shows what comes back.

The fun bits I've tinkered with so far:

- **DM-style chat UI** — multiple tabs so several chats can keep working at once, archived/deleted conversations, searchable sidebar list, `/` command palette, photos/vision attachments and any-file uploads (picker, drag & drop, or paste)
- **Thinking & tool activity** — soft dashed lavender thinking bubbles with italic serif prose and a quote mark (auto-open while streaming, quiet ghost row when collapsed), tool cards with live output, and little animated glyphs (a violet constellation while thinking, a cyan rotor while running commands)
- **8 themes** — 4 dark + 4 light, live-preview picker in Settings → Appearance, plus an optional **Frosted glass** toggle (a semi-transparent Acrylic window — your desktop softly blurs through the translucent panels with drifting theme light — over any theme) and profile customization (your name/avatar/status and the assistant's)
- **Pastel code blocks** — syntax highlighting in soft multi-hue colors, copy buttons, wide single-row tooltips
- **Little battery tube** — a compact usage gauge in the header that fills up with context usage (neutral → amber → red)
- **Rewind** — `/rewind` restores both the conversation and your workspace files to before an earlier message (powered by the bundled `pi-claude-rewind` extension; uses shadow-Git snapshots when Git is available and a built-in local snapshot store when it isn't), with `/redo-rewind` to undo the last rewind. Rewind skips the home folder itself and very large workspaces (over 20,000 files or 512 MB) — choose a project folder as your workspace to enable file restore.
- **Hide messages** — slide the current conversation out to the left when you want a quiet screen
- **Installer + sign-in helper** — a self-contained installer that sets up TerAI and (if missing) pi + Node, then offers to sign in with your account or an API key; API keys are checked against the provider before setup reports success
- **Signed auto-updater** — optional in-app updates from a signed feed
- **Diagnostic logs** — Settings → Logs & diagnostics records app errors, pi stderr, and process/update events to `%APPDATA%\com.terai.app\logs\terai.log` (rotated at 2 MB, secrets redacted; no prompts or attachments), with **Copy recent logs** and **Open logs folder**

## Getting it

**Easy way (Windows 10/11):** grab the installer from the project's GitHub Releases. It's a hobby build, so expect the occasional rough edge. It includes pi and a Node runtime, so you don't need those pre-installed (a fresh PC may still want Git Bash for pi's bash tool; pi's PowerShell tool works without it).

**From source:**

```sh
npm install
npm run tauri dev
```

See [`docs/DEVELOPING.md`](docs/DEVELOPING.md) for building the installer, bundling pi, the updater signing/release flow, architecture notes, and shortcuts.

## Please read this before typing your bank password

- This is experimental, hobby-grade software. Back up anything you care about.
- TerAI is a front-end for a coding agent that can **run shell commands and edit files** with your user permissions. Only point it at things you trust, and keep an eye on what it does. You're responsible for what you ask it to run.
- It doesn't ship any AI model — you sign in to pi with your own account or API key, and your prompts go to whichever provider you choose.
- No telemetry, no analytics, no phoning home. TerAI just talks to pi locally.

## The boring but important legal-ish bit

- **License:** TerAI is open source under the [MIT License](LICENSE). Provided **as-is, with no warranty** — see `LICENSE` for the full terms.
- **Third-party stuff:** the installer bundles the [pi coding agent](https://github.com/earendil-works/pi) (MIT, © Earendil Inc.) and a [Node.js](https://nodejs.org) runtime (MIT and its bundled third-party notices). Their license texts live in [`licenses/`](licenses/), and a fuller summary is in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md). All other libraries (Tauri, Svelte, Lucide, highlight.js, markdown-it, etc.) remain under their own licenses.
- **Non-affiliation:** Discord is a trademark of Discord Inc. TerAI is an independent fan-sized side project, not affiliated with or endorsed by Discord, Earendil Inc./pi, or any model provider. All other trademarks belong to their respective owners.
- **Security & privacy:** see [`SECURITY.md`](SECURITY.md).

## Credits

Made by **Galaxib** ([@Galaxib](https://github.com/Galaxib)). Big thanks to the people who made the tools this toy leans on: **pi** (Earendil Inc.), **Tauri**, **Svelte**, **Vite**, **Lucide**, **highlight.js**, **markdown-it**, and **Node.js**. Built mostly for the joy of making something silly and useful at the same time.

Inside the app, **Settings → About → Credits & licenses** shows the same acknowledgements with quick links to each project and license.

If you send the installer to a friend, send `LICENSE`, `THIRD-PARTY-NOTICES.md` and the `licenses/` folder along with it — that keeps the third-party licenses happy. :)
