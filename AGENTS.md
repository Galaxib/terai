# TerAI — working notes

- Windows desktop chat app for the `pi` coding agent (Tauri v2 + Svelte 5 + Vite).
- Never commit or push unless the user explicitly asks.
- Keep the monochrome Discord-style look; run `npm run themes` after editing `scripts/themes.json`.
- Test via WebView2 CDP on port 9222 with a temporary `WEBVIEW2_USER_DATA_FOLDER`; clean up test sessions, attachments, and `file-history` afterwards.

## Release checklist

1. Bump the version together in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json` (e.g. `0.1.5`).
2. Build the signed installer:
   `TAURI_SIGNING_PRIVATE_KEY="C:/Users/User/.tauri/terai-updater.key" npm run tauri build`
3. Generate `latest.json`:
   `node scripts/make-update-manifest.mjs --installer src-tauri/target/release/bundle/nsis/TerAI_<ver>_x64-setup.exe --version <ver> --url https://github.com/Galaxib/terai/releases/download/v<ver> --notes "<notes>" --out <temp>/latest.json`
4. Commit (message like `v0.1.5`), push `main`, create a GitHub release whose title is just `v<ver>`.
5. Upload **only** these assets:
   - `TerAI_<ver>_x64-setup.exe`
   - `TerAI_<ver>_x64-setup.exe.sig`
   - `latest.json`

   Do not attach zip bundles, duplicated license/security docs, or extra files.
6. Keep release notes short (one bullet per major change).
