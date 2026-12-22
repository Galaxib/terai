<script lang="ts">
  import { onMount } from 'svelte';
  import { X, FolderOpen, Upload, RotateCcw, Check, Heart } from '@lucide/svelte';
  import Modal from './Modal.svelte';
  import Avatar from './Avatar.svelte';
  import AvatarCropper from './AvatarCropper.svelte';
  import CreditsModal from './CreditsModal.svelte';
  import { app } from '../state.svelte';
  import { closePicker, applySettings, pickWorkspaceFolder, changeWorkspace, signInToPi, reconnect } from '../session';
  import { fileToProfileSource } from '../images';
  import { themesByMode, themeById, type ThemeMode } from '../themeMeta';
  import { updater } from '../updater.svelte';
  import { openUrl, getLogInfo, readRecentLogs, openLogsFolder, type LogInfo } from '../pi';
  import { copyText } from '../clipboard';

  const THEME_MODES: ThemeMode[] = ['dark', 'light'];

  onMount(() => {
    void updater.checkVersion();
    void refreshLogInfo();
  });

  let logInfo = $state<LogInfo | null>(null);

  async function refreshLogInfo() {
    try {
      logInfo = await getLogInfo();
    } catch {
      /* ignore */
    }
  }

  async function copyRecentLogs() {
    try {
      const text = await readRecentLogs(65536);
      if (!text.trim()) {
        app.toast('No logs yet');
        return;
      }
      const ok = await copyText(text);
      app.toast(ok ? 'Recent logs copied' : 'Could not copy logs');
    } catch {
      app.toast('Could not read logs');
    }
  }

  async function openLogFolder() {
    try {
      await openLogsFolder();
    } catch {
      app.toast('Could not open logs folder');
    }
  }

  async function openRelease() {
    if (!updater.githubUrl) return;
    try {
      await openUrl(updater.githubUrl);
    } catch {
      app.toast('Could not open the release page');
    }
  }

  async function openSignIn() {
    closePicker();
    await signInToPi();
  }

  async function refreshConnection() {
    closePicker();
    app.toast('Reconnecting…');
    await reconnect();
    if (app.connected) app.toast('Reconnected');
  }

  type PhotoTarget = 'user' | 'assistant';

  let assistantName = $state(app.settings.assistantName || 'TerAI');
  let assistantAvatar = $state<string | null>(app.settings.avatarDataUrl);
  let userName = $state(app.settings.userName || 'You');
  let userAvatar = $state<string | null>(app.settings.userAvatarDataUrl);
  let userStatus = $state(app.settings.userStatus || '');
  let motion = $state<'system' | 'full' | 'reduced'>(
    app.settings.reduceMotion === true ? 'reduced' : app.settings.reduceMotion === false ? 'full' : 'system',
  );
  let theme = $state(themeById(app.settings.theme).id);
  let glass = $state(!!app.settings.glass);

  let photoTarget: PhotoTarget = 'user';
  let saveError = $state('');
  let showCredits = $state(false);
  let photoInput: HTMLInputElement | undefined;
  let crop = $state.raw<{ target: PhotoTarget; src: string } | null>(null);

  function pickPhoto(target: PhotoTarget) {
    photoTarget = target;
    photoInput?.click();
  }

  async function onPhotoPicked(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const src = await fileToProfileSource(file);
    if (!src) {
      app.toast('Could not read that image — try a JPG, PNG, WebP or GIF file');
      return;
    }
    crop = { target: photoTarget, src };
  }

  function applyCrop(dataUrl: string) {
    const target = crop?.target;
    if (target === 'user') userAvatar = dataUrl;
    else if (target === 'assistant') assistantAvatar = dataUrl;
    crop = null;
  }

  function chooseTheme(id: string) {
    theme = id;
    // live preview behind the settings dialog; reverted on Cancel
    document.documentElement.dataset.theme = id;
  }

  function revertTheme() {
    document.documentElement.dataset.theme = themeById(app.settings.theme).id;
  }

  function revertGlass() {
    document.documentElement.classList.toggle('glass', !!app.settings.glass);
  }

  function toggleGlass() {
    glass = !glass;
    document.documentElement.classList.toggle('glass', glass);
  }

  function cancel() {
    revertTheme();
    revertGlass();
    closePicker();
  }

  function save() {
    saveError = '';
    try {
      const ok = applySettings({
        assistantName: assistantName.trim() || 'TerAI',
        avatarDataUrl: assistantAvatar,
        userName: userName.trim() || 'You',
        userAvatarDataUrl: userAvatar,
        userStatus: userStatus.trim(),
        theme,
        glass,
        reduceMotion: motion === 'reduced' ? true : motion === 'full' ? false : null,
      });
      if (!ok) {
        saveError = 'Could not save settings — local storage is full. Try a smaller profile photo or reset one of the avatars.';
        return;
      }
    } catch (e) {
      saveError = 'Could not save settings: ' + (e instanceof Error ? e.message : String(e));
      return;
    }
    closePicker();
    app.toast('Settings saved');
  }

  async function changeFolder() {
    const dir = await pickWorkspaceFolder(app.currentCwd || app.workspace);
    if (!dir) return; // cancelled: keep Settings open with unsaved edits
    revertTheme();
    revertGlass();
    closePicker();
    await changeWorkspace(dir);
  }
</script>

<Modal onclose={cancel} width="560px" label="Settings">
  <div class="settings">
    <input
      bind:this={photoInput}
      type="file"
      accept="image/*,.jpg,.jpeg,.jfif,.png,.webp,.gif,.bmp"
      hidden
      onchange={onPhotoPicked}
    />

    <div class="set-head">
      <div class="set-title">Settings</div>
      <button class="x-btn" onclick={cancel} aria-label="Close"><X size={18} /></button>
    </div>

    <div class="set-body">
      <!-- Your profile -->
      <div class="set-section">
        <div class="sec-label">Your profile</div>
        <div class="id-row">
          <button class="avatar-btn" onclick={() => pickPhoto('user')} title="Change profile photo" aria-label="Change profile photo">
            <Avatar name={userName || 'You'} image={userAvatar} size={60} />
            <span class="avatar-edit"><Upload size={11} /></span>
          </button>
          <div class="id-fields">
            <label class="field-label" for="terai-user-name">Display name</label>
            <input
              id="terai-user-name"
              class="field-input"
              bind:value={userName}
              maxlength="32"
              placeholder="You"
              spellcheck="false"
              autocomplete="off"
            />
            <label class="field-label" for="terai-user-status">Status <span class="opt">(optional)</span></label>
            <input
              id="terai-user-status"
              class="field-input"
              bind:value={userStatus}
              maxlength="48"
              placeholder="e.g. Building something cool"
              spellcheck="false"
              autocomplete="off"
            />
            <div class="id-actions">
              <button class="btn ghost small" onclick={() => pickPhoto('user')}><Upload size={13} /> Change photo</button>
              {#if userAvatar}<button class="btn ghost small" onclick={() => (userAvatar = null)}><RotateCcw size={13} /> Reset photo</button>{/if}
            </div>
          </div>
        </div>
        <div class="set-hint">Shown on your messages and in the sidebar footer. Uploading a photo opens a positioning view where you can drag to reposition and zoom.</div>
      </div>

      <!-- Assistant profile -->
      <div class="set-section">
        <div class="sec-label">Assistant profile</div>
        <div class="id-row">
          <button class="avatar-btn" onclick={() => pickPhoto('assistant')} title="Change assistant photo" aria-label="Change assistant photo">
            <Avatar name={assistantName || 'T'} image={assistantAvatar} size={60} />
            <span class="avatar-edit"><Upload size={11} /></span>
          </button>
          <div class="id-fields">
            <label class="field-label" for="terai-name">Display name</label>
            <input
              id="terai-name"
              class="field-input"
              bind:value={assistantName}
              maxlength="32"
              placeholder="TerAI"
              spellcheck="false"
              autocomplete="off"
            />
            <div class="id-actions">
              <button class="btn ghost small" onclick={() => pickPhoto('assistant')}><Upload size={13} /> Change photo</button>
              {#if assistantAvatar}<button class="btn ghost small" onclick={() => (assistantAvatar = null)}><RotateCcw size={13} /> Reset photo</button>{/if}
            </div>
          </div>
        </div>
      </div>

      <div class="set-section">
        <div class="sec-label">Appearance</div>
        <div class="theme-groups">
          {#each THEME_MODES as mode (mode)}
            <div class="theme-group">
              <div class="theme-group-title">{mode === 'dark' ? 'Dark themes' : 'Light themes'}</div>
              <div class="theme-grid">
                {#each themesByMode(mode) as t (t.id)}
                  <button
                    type="button"
                    class="theme-card"
                    class:selected={theme === t.id}
                    onclick={() => chooseTheme(t.id)}
                    aria-pressed={theme === t.id}
                    title="{t.label} ({t.mode})"
                  >
                    <span class="theme-preview" style="background:{t.preview.chat};border-color:{t.preview.border}">
                      <span class="tp-side" style="background:{t.preview.sidebar}"></span>
                      <span class="tp-main">
                        <span class="tp-line" style="background:{t.preview.surface}"></span>
                        <span class="tp-line short" style="background:{t.preview.surface}"></span>
                      </span>
                      <span class="tp-dot" style="background:{t.preview.accent}"></span>
                    </span>
                    <span class="theme-name">{t.label}</span>
                    {#if theme === t.id}
                      <span class="theme-check" style="background:{t.preview.accent};color:{t.preview.accentFg}"><Check size={10} /></span>
                    {/if}
                  </button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
        <div class="set-hint">Click a theme to preview it live. Press Save to keep it, or Cancel to revert.</div>
        <div class="glass-row">
          <div class="glass-text">
            <div class="glass-title">Frosted glass</div>
            <div class="glass-sub">
              Translucent window: your desktop shows through softly blurred glass, with a hint of theme color. Off keeps the flat look.
            </div>
          </div>
          <button
            type="button"
            class="switch"
            class:on={glass}
            role="switch"
            aria-checked={glass}
            aria-label="Frosted glass"
            onclick={toggleGlass}
          >
            <span class="knob"></span>
          </button>
        </div>
      </div>

      <div class="set-section">
        <div class="sec-label">Workspace</div>
        <div class="ws-row">
          <span class="ws-path" title={app.currentCwd || app.workspace}>{app.currentCwd || app.workspace || 'Not set'}</span>
          <button class="btn ghost small" onclick={changeFolder}><FolderOpen size={13} /> Change…</button>
        </div>
        <div class="set-hint">Changing the workspace starts a new conversation in the selected folder. Conversations open in the folder they were created in.</div>
      </div>

      <div class="set-section">
        <div class="sec-label">Motion</div>
        <div class="motion-opts">
          <label class="radio-row"><input type="radio" name="motion" value="system" bind:group={motion} /><span>Follow system</span></label>
          <label class="radio-row"><input type="radio" name="motion" value="full" bind:group={motion} /><span>Full animations</span></label>
          <label class="radio-row"><input type="radio" name="motion" value="reduced" bind:group={motion} /><span>Reduced motion</span></label>
        </div>
      </div>

      <div class="set-section">
        <div class="sec-label">pi account</div>
        <div class="acct-actions">
          <button type="button" class="btn ghost small" onclick={() => void openSignIn()}>Sign in to pi…</button>
          <button type="button" class="btn ghost small" onclick={() => void refreshConnection()}>Reconnect</button>
        </div>
        <div class="set-hint">Sign in with a browser or API key. The helper verifies API keys with the provider before finishing; use Reconnect after changing credentials.</div>
      </div>

      <div class="set-section">
        <div class="sec-label">Logs &amp; diagnostics</div>
        <div class="acct-actions">
          <button type="button" class="btn ghost small" onclick={() => void copyRecentLogs()}>Copy recent logs</button>
          <button type="button" class="btn ghost small" onclick={() => void openLogFolder()}>Open logs folder</button>
        </div>
        <div class="set-hint">Logs record app errors, pi stderr, and process/update events — not prompts, attachments, or API keys.{#if logInfo?.path}<br /><code class="log-path">{logInfo.path}</code>{/if}</div>
      </div>

      <div class="set-section">
        <div class="sec-label">Version &amp; updates</div>
        <div class="update-row">
          <div class="update-info">
            <div class="update-line">
              <span class="update-ver">TerAI {updater.version || '…'}</span>
              {#if updater.versionStatus === 'checking'}
                <span class="update-status">Checking GitHub…</span>
              {:else if updater.versionStatus === 'update'}
                <span class="update-status ok">v{updater.githubVersion} available</span>
              {:else if updater.versionStatus === 'equal'}
                <span class="update-status">Up to date</span>
              {:else if updater.versionStatus === 'ahead'}
                <span class="update-status">Newer than GitHub</span>
              {:else if updater.status === 'downloading'}
                <span class="update-status">Downloading… {updater.percent != null ? updater.percent + '%' : ''}</span>
              {:else if updater.status === 'installing'}
                <span class="update-status">Installing…</span>
              {/if}
            </div>
            {#if updater.githubVersion && updater.versionStatus !== 'idle'}
              <div class="update-compare">
                <span>GitHub latest: <strong>v{updater.githubVersion}</strong></span>
                {#if updater.githubUrl}
                  <button type="button" class="link-btn" onclick={openRelease}>View release</button>
                {/if}
              </div>
            {/if}
            {#if updater.versionStatus === 'error'}
              <div class="update-error">{updater.githubError}</div>
            {/if}
            {#if updater.status === 'available' && updater.available}
              <div class="update-notes">{updater.available.body || 'A new version is ready to install.'}</div>
            {:else if updater.status === 'error'}
              <div class="update-error">{updater.error}</div>
            {/if}
          </div>
          <div class="update-actions">
            {#if updater.status === 'available'}
              <button type="button" class="btn" onclick={() => void updater.install()}>Install update</button>
            {:else if updater.status === 'downloading' || updater.status === 'installing'}
              <button type="button" class="btn" disabled>Installing…</button>
            {:else}
              <button type="button" class="btn ghost" onclick={() => void updater.checkAll()} disabled={updater.versionStatus === 'checking' || updater.status === 'checking'}>{updater.versionStatus === 'checking' ? 'Checking…' : 'Check version'}</button>
            {/if}
          </div>
        </div>
        {#if updater.status === 'downloading'}
          <div class="update-bar"><div style="width:{updater.percent ?? 8}%"></div></div>
        {/if}
        <label class="field-label" for="terai-feed-url">Update feed URL <span class="opt">(optional)</span></label>
        <input
          id="terai-feed-url"
          class="field-input"
          value={updater.feedUrl}
          oninput={(e) => updater.setFeedUrl(e.currentTarget.value)}
          placeholder="Default feed (set when publishing releases)"
          spellcheck="false"
          autocomplete="off"
        />
        <div class="set-hint">Leave empty to use the built-in release feed. You can point this at any HTTPS latest.json update manifest (http://localhost is allowed for testing).</div>
      </div>

      <div class="set-section">
        <div class="sec-label">About</div>
        <div class="about-grid">
          <span>Version</span><span>TerAI {updater.version || '0.1.0'}</span>
          <span>Agent</span><span>pi · {app.model ? `${app.model.provider}/${app.model.id}` : 'no model selected'}</span>
          <span>Home</span><span>{app.home || '—'}</span>
          <span>Workspace</span><span>{app.workspace || '—'}</span>
        </div>
        <div class="about-actions">
          <button type="button" class="btn ghost small" onclick={() => (showCredits = true)}><Heart size={13} /> Credits &amp; licenses</button>
        </div>
      </div>
    </div>

    <div class="set-foot">
      {#if saveError}<div class="save-error" role="alert">{saveError}</div>{/if}
      <div class="foot-actions">
        <button class="btn ghost" onclick={cancel}>Cancel</button>
        <button class="btn" onclick={save}><Check size={14} /> Save</button>
      </div>
    </div>
  </div>
</Modal>

{#if crop}
  <AvatarCropper
    src={crop.src}
    title={crop.target === 'user' ? 'Position your profile photo' : 'Position assistant photo'}
    onApply={applyCrop}
    onCancel={() => (crop = null)}
  />
{/if}

{#if showCredits}
  <CreditsModal onclose={() => (showCredits = false)} />
{/if}

<style>
  .settings {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .set-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 16px 10px 18px;
  }
  .set-title {
    font-size: 15px;
    font-weight: 650;
    color: var(--text-strong);
  }
  .x-btn {
    width: 30px;
    height: 30px;
    display: grid;
    place-items: center;
    border-radius: 7px;
    color: var(--text-4);
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .x-btn:hover {
    background: var(--bg-raised);
    color: var(--text-strong);
  }
  .set-body {
    overflow-y: auto;
    max-height: calc(100vh - 210px);
    padding: 4px 18px 10px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .set-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .sec-label {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--text-4);
  }
  .id-row {
    display: flex;
    gap: 14px;
    align-items: flex-start;
  }
  .avatar-btn {
    position: relative;
    flex: none;
    border-radius: 50%;
    padding: 0;
    transition: transform 0.16s var(--ease);
  }
  .avatar-btn:hover {
    transform: scale(1.04);
  }
  .avatar-btn:active {
    transform: scale(0.97);
  }
  .avatar-edit {
    position: absolute;
    right: -2px;
    bottom: -2px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-fg);
    display: grid;
    place-items: center;
    border: 2px solid var(--bg-overlay);
    box-sizing: border-box;
    transition: transform 0.16s var(--ease);
  }
  .avatar-btn:hover .avatar-edit {
    transform: scale(1.1);
  }
  .id-fields {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .field-label {
    font-size: 12px;
    color: var(--text-3);
    margin-top: 1px;
  }
  .field-label .opt {
    color: var(--text-4);
    font-size: 11px;
  }
  .field-input {
    height: 36px;
    background: var(--bg-well);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0 11px;
    font-size: 13.5px;
    color: var(--text);
    outline: none;
    transition: border-color 0.16s var(--ease);
  }
  .field-input:focus {
    border-color: var(--border-focus);
  }
  .id-actions {
    display: flex;
    gap: 6px;
    margin-top: 3px;
    flex-wrap: wrap;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--accent-fg);
    background: var(--accent);
    border: 1px solid var(--accent);
    border-radius: 7px;
    padding: 7px 13px;
    transition:
      transform 0.14s var(--ease),
      background-color 0.14s var(--ease),
      border-color 0.14s var(--ease);
  }
  .btn:hover {
    transform: translateY(-1px);
  }
  .btn:active {
    transform: scale(0.97);
  }
  .btn.ghost {
    background: transparent;
    color: var(--text);
    border-color: var(--border-strong);
  }
  .btn.ghost:hover {
    background: var(--bg-raised);
  }
  .btn.small {
    font-size: 12px;
    padding: 5px 9px;
    border-radius: 6px;
  }
  .update-row {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }
  .update-info {
    flex: 1;
    min-width: 0;
  }
  .update-line {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
  }
  .update-ver {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text);
  }
  .update-status {
    font-size: 12px;
    color: var(--text-4);
  }
  .update-status.ok {
    color: var(--accent);
    font-weight: 600;
  }
  .update-compare {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 4px;
    font-size: 12px;
    color: var(--text-3);
  }
  .update-compare strong {
    color: var(--text-2);
    font-weight: 600;
  }
  .link-btn {
    font-size: 12px;
    color: var(--text-3);
    text-decoration: underline;
    text-underline-offset: 2px;
    padding: 0;
  }
  .link-btn:hover {
    color: var(--text);
  }
  .update-notes {
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.45;
    color: var(--text-3);
    white-space: pre-line;
    max-height: 84px;
    overflow-y: auto;
  }
  .update-error {
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.45;
    color: var(--danger);
  }
  .acct-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .acct-actions .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .log-path {
    display: inline-block;
    margin-top: 3px;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-4);
    word-break: break-all;
    user-select: text;
  }
  .update-actions {
    flex: none;
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: default;
    transform: none;
  }
  .update-bar {
    height: 4px;
    border-radius: 2px;
    background: var(--bg-well);
    overflow: hidden;
  }
  .update-bar > div {
    height: 100%;
    background: var(--accent);
    transition: width 0.2s linear;
  }
  .glass-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 2px;
    padding: 9px 11px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--bg-well);
  }
  .glass-text {
    flex: 1;
    min-width: 0;
  }
  .glass-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
  }
  .glass-sub {
    margin-top: 2px;
    font-size: 11.5px;
    line-height: 1.4;
    color: var(--text-4);
  }
  .switch {
    position: relative;
    flex: none;
    width: 38px;
    height: 22px;
    border-radius: 999px;
    background: var(--bg-raised);
    border: 1px solid var(--border-strong);
    padding: 0;
    transition:
      background-color 0.18s var(--ease),
      border-color 0.18s var(--ease);
  }
  .switch .knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--text-3);
    transition:
      transform 0.18s var(--ease),
      background-color 0.18s var(--ease);
  }
  .switch.on {
    background: var(--accent);
    border-color: var(--accent);
  }
  .switch.on .knob {
    transform: translateX(16px);
    background: var(--accent-fg);
  }
  .theme-groups {
    display: flex;
    flex-direction: column;
    gap: 11px;
  }
  .theme-group-title {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-4);
    margin-bottom: 5px;
  }
  .theme-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }
  .theme-card {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 5px;
    padding: 5px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background: var(--bg-well);
    text-align: left;
    transition:
      transform 0.15s var(--ease),
      border-color 0.15s var(--ease),
      background-color 0.15s var(--ease);
  }
  .theme-card:hover {
    transform: translateY(-2px);
    border-color: var(--border-strong);
    background: var(--bg-surface);
  }
  .theme-card:active {
    transform: translateY(0) scale(0.98);
  }
  .theme-card.selected {
    border-color: var(--accent);
    background: var(--bg-surface);
    box-shadow: 0 0 0 1px var(--accent);
  }
  .theme-preview {
    position: relative;
    display: flex;
    height: 44px;
    border-radius: 6px;
    overflow: hidden;
    border: 1px solid;
  }
  .tp-side {
    width: 30%;
    height: 100%;
    flex: none;
  }
  .tp-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    padding: 0 7px;
  }
  .tp-line {
    height: 5px;
    width: 82%;
    border-radius: 3px;
  }
  .tp-line.short {
    width: 55%;
  }
  .tp-dot {
    position: absolute;
    right: 6px;
    bottom: 6px;
    width: 9px;
    height: 9px;
    border-radius: 50%;
  }
  .theme-name {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-2);
    padding-left: 2px;
  }
  .theme-card.selected .theme-name {
    color: var(--text-strong);
  }
  .theme-check {
    position: absolute;
    top: -5px;
    right: -5px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--bg-overlay);
    box-sizing: border-box;
    animation: popIn 0.16s var(--ease) both;
  }
  .ws-row {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--bg-well);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 7px 8px 7px 11px;
  }
  .ws-path {
    flex: 1;
    min-width: 0;
    font-family: var(--mono);
    font-size: 12px;
    color: var(--text-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    user-select: text;
  }
  .set-hint {
    font-size: 12px;
    color: var(--text-4);
    line-height: 1.45;
  }
  .motion-opts {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .radio-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-2);
    cursor: pointer;
  }
  .radio-row input {
    accent-color: var(--accent);
  }
  .about-actions {
    display: flex;
    gap: 6px;
    margin-top: 8px;
  }
  .about-grid {
    display: grid;
    grid-template-columns: 84px 1fr;
    gap: 5px 10px;
    font-size: 12.5px;
  }
  .about-grid span:nth-child(odd) {
    color: var(--text-4);
  }
  .about-grid span:nth-child(even) {
    color: var(--text-2);
    word-break: break-all;
    user-select: text;
  }
  .set-foot {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 18px 16px;
    border-top: 1px solid var(--border-soft);
  }
  .save-error {
    flex: 1;
    min-width: 0;
    font-size: 12px;
    line-height: 1.35;
    color: var(--danger);
  }
  .foot-actions {
    display: flex;
    gap: 8px;
    margin-left: auto;
    flex: none;
  }
</style>
