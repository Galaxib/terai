import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { relaunch } from '@tauri-apps/plugin-process';
import { getAppVersion } from './pi';

export interface AvailableUpdate {
  version: string;
  current_version: string;
  date?: string | null;
  body?: string | null;
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'uptodate'
  | 'error';

const FEED_KEY = 'terai.updateFeed';

type ProgressPayload = { chunk?: number; total?: number | null };

class UpdaterState {
  status = $state<UpdateStatus>('idle');
  version = $state('');
  available = $state.raw<AvailableUpdate | null>(null);
  downloaded = $state(0);
  total = $state<number | null>(null);
  error = $state('');
  feedUrl = $state('');
  dismissedVersion = $state('');
  private wired = false;
  private initialized = false;

  get percent(): number | null {
    if (!this.total || this.total <= 0) return null;
    return Math.min(100, Math.round((this.downloaded / this.total) * 100));
  }

  get bannerVisible(): boolean {
    if (this.status === 'downloading' || this.status === 'installing') return true;
    return (
      this.status === 'available' &&
      !!this.available &&
      this.dismissedVersion !== this.available.version
    );
  }

  async init() {
    if (this.initialized) return;
    this.initialized = true;
    try {
      this.feedUrl = localStorage.getItem(FEED_KEY) || '';
    } catch {
      /* ignore */
    }
    try {
      this.version = await getAppVersion();
    } catch {
      /* ignore */
    }
    if (!this.wired) {
      this.wired = true;
      await listen<ProgressPayload>('updater://progress', (e) => {
        const p = e.payload ?? {};
        if (typeof p.total === 'number' && p.total > 0) this.total = p.total;
        if (typeof p.chunk === 'number') this.downloaded += p.chunk;
      });
      await listen('updater://installing', () => {
        this.status = 'installing';
      });
    }
    // Silent background check shortly after launch; failures stay quiet.
    setTimeout(() => {
      void this.check(false);
    }, 4000);
  }

  setFeedUrl(value: string) {
    this.feedUrl = value;
    try {
      localStorage.setItem(FEED_KEY, value.trim());
    } catch {
      /* ignore */
    }
  }

  private endpointArg(): string | null {
    const v = this.feedUrl.trim();
    return v ? v : null;
  }

  private formatError(e: unknown): string {
    const s = typeof e === 'string' ? e : e instanceof Error ? e.message : String(e);
    return s.replace(/^Error:\s*/, '');
  }

  async check(manual = true) {
    if (this.status === 'checking' || this.status === 'downloading' || this.status === 'installing') {
      return;
    }
    this.status = 'checking';
    this.error = '';
    try {
      const info = await invoke<AvailableUpdate | null>('check_update', {
        endpoint: this.endpointArg(),
      });
      if (info) {
        this.available = info;
        this.dismissedVersion = '';
        this.status = 'available';
      } else {
        this.available = null;
        this.status = 'uptodate';
      }
    } catch (e) {
      const msg = this.formatError(e);
      if (msg === 'not-configured') {
        this.status = manual ? 'error' : 'idle';
        if (manual) {
          this.error =
            'No update server is configured yet. Enter the latest.json feed URL for your releases below.';
        }
      } else if (manual) {
        this.status = 'error';
        this.error = msg;
      } else {
        this.status = 'idle';
      }
    }
  }

  dismiss() {
    if (this.available) this.dismissedVersion = this.available.version;
  }

  async install() {
    const av = this.available;
    if (!av || this.status === 'downloading' || this.status === 'installing') return;
    this.status = 'downloading';
    this.error = '';
    this.downloaded = 0;
    this.total = null;
    try {
      await invoke('install_update', { endpoint: this.endpointArg(), version: av.version });
      // On Windows the updater exits and the installer restarts TerAI; on other
      // platforms relaunch explicitly.
      this.status = 'installing';
      try {
        await relaunch();
      } catch {
        /* ignore */
      }
    } catch (e) {
      this.status = 'error';
      this.error = this.formatError(e);
    }
  }
}

export const updater = new UpdaterState();
