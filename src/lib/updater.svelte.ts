import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { relaunch } from '@tauri-apps/plugin-process';
import { getAppVersion } from './pi';
import { logError, logInfo, logWarn } from './logger';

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
const GITHUB_LATEST_API = 'https://api.github.com/repos/Galaxib/terai/releases/latest';
const GITHUB_RELEASES_URL = 'https://github.com/Galaxib/terai/releases/latest';

type ProgressPayload = { chunk?: number; total?: number | null };

function cleanVersion(v: string): string {
  return v.trim().replace(/^v/i, '');
}

function compareVersions(a: string, b: string): number {
  const parse = (raw: string) => {
    const clean = cleanVersion(raw).split('+')[0];
    const dash = clean.indexOf('-');
    const core = dash >= 0 ? clean.slice(0, dash) : clean;
    const pre = dash >= 0 ? clean.slice(dash + 1) : '';
    const nums = core.split('.').map((n) => parseInt(n, 10) || 0);
    while (nums.length < 3) nums.push(0);
    return { nums, pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  if (!x.pre && y.pre) return 1;
  if (x.pre && !y.pre) return -1;
  if (x.pre !== y.pre) return x.pre > y.pre ? 1 : -1;
  return 0;
}

class UpdaterState {
  status = $state<UpdateStatus>('idle');
  version = $state('');
  available = $state.raw<AvailableUpdate | null>(null);
  downloaded = $state(0);
  total = $state<number | null>(null);
  error = $state('');
  feedUrl = $state('');
  dismissedVersion = $state('');
  githubVersion = $state('');
  githubUrl = $state('');
  githubError = $state('');
  githubChecking = $state(false);
  githubCheckedAt = $state(0);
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

  /** How the installed version compares with the latest GitHub release. */
  get versionStatus(): 'idle' | 'checking' | 'equal' | 'update' | 'ahead' | 'error' {
    if (this.githubChecking) return 'checking';
    if (this.githubError) return 'error';
    if (!this.githubVersion || !this.version) return 'idle';
    const cmp = compareVersions(this.githubVersion, this.version);
    return cmp > 0 ? 'update' : cmp < 0 ? 'ahead' : 'equal';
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

  /** Fetch the latest GitHub release and compare its tag with the app version. */
  async checkVersion(force = false) {
    if (this.githubChecking) return;
    if (!force && this.githubCheckedAt && Date.now() - this.githubCheckedAt < 5 * 60 * 1000) return;
    this.githubChecking = true;
    this.githubError = '';
    try {
      const res = await fetch(GITHUB_LATEST_API, { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 403 || res.status === 429) {
          throw new Error('GitHub API rate limit reached — try again later.');
        }
        throw new Error(`GitHub returned ${res.status}.`);
      }
      const data = await res.json();
      const ver = cleanVersion(String(data?.tag_name ?? data?.name ?? ''));
      if (!ver) throw new Error('GitHub release has no version tag.');
      this.githubVersion = ver;
      this.githubUrl = typeof data?.html_url === 'string' && data.html_url ? data.html_url : GITHUB_RELEASES_URL;
      this.githubCheckedAt = Date.now();
    } catch (e) {
      const raw = this.formatError(e);
      logWarn('updater', `GitHub version check failed: ${raw}`);
      this.githubError = /failed to fetch|networkerror|load failed/i.test(raw)
        ? 'Could not reach GitHub. Check your internet connection.'
        : raw;
    } finally {
      this.githubChecking = false;
    }
  }

  /** Manual check: refresh both the GitHub version comparison and the updater feed. */
  async checkAll() {
    await Promise.all([this.checkVersion(true), this.check(true)]);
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
        logError('updater', msg, 'update check failed');
      } else {
        this.status = 'idle';
        logWarn('updater', `background update check failed: ${msg}`);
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
      logInfo('updater', `update ${av.version} installed`);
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
      logError('updater', this.error, `install update ${av.version} failed`);
    }
  }
}

export const updater = new UpdaterState();
