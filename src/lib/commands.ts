import type { CommandInfo } from './types';

export interface BuiltinDef {
  name: string;
  description: string;
  argHint?: string;
  /** selecting from the palette inserts `/name ` instead of running immediately */
  insertOnly?: boolean;
}

export const BUILTINS: BuiltinDef[] = [
  { name: 'new', description: 'Start a new conversation' },
  { name: 'model', description: 'Switch the model', argHint: '[provider/model]' },
  { name: 'thinking', description: 'Set the thinking level', argHint: '[level]' },
  { name: 'resume', description: 'Switch to another conversation' },
  { name: 'name', description: 'Rename this conversation', argHint: '[name]', insertOnly: true },
  { name: 'compact', description: 'Compact the conversation context', argHint: '[instructions]', insertOnly: true },
  { name: 'session', description: 'Show session details and usage' },
  { name: 'fork', description: 'Branch a new conversation from an earlier message' },
  { name: 'clone', description: 'Duplicate this conversation' },
  { name: 'export', description: 'Export the conversation as HTML', argHint: '[path]' },
  { name: 'copy', description: 'Copy the last reply' },
  { name: 'settings', description: 'Open settings' },
  { name: 'help', description: 'Show shortcuts and command help' },
  { name: 'stop', description: 'Stop the current reply' },
];

export interface PaletteOption {
  key: string;
  name: string;
  description: string;
  argHint?: string;
  tag: string;
  builtin?: BuiltinDef;
  insertOnly: boolean;
}

export function buildPalette(query: string, discovered: CommandInfo[]): PaletteOption[] {
  const q = query.trim().toLowerCase();
  const opts: PaletteOption[] = [];

  for (const b of BUILTINS) {
    if (!q || b.name.toLowerCase().includes(q)) {
      opts.push({
        key: `b:${b.name}`,
        name: b.name,
        description: b.description,
        argHint: b.argHint,
        tag: 'built-in',
        builtin: b,
        insertOnly: !!b.insertOnly,
      });
    }
  }

  for (const c of discovered) {
    if (!c?.name) continue;
    const hay = `${c.name} ${c.description ?? ''}`.toLowerCase();
    if (!q || hay.includes(q)) {
      opts.push({
        key: `d:${c.name}`,
        name: c.name,
        description: c.description || '',
        tag: c.source === 'prompt' ? 'template' : c.source === 'skill' ? 'skill' : 'extension',
        insertOnly: true,
      });
    }
  }

  return opts.slice(0, 14);
}

export const THINKING_DESCRIPTIONS: Record<string, string> = {
  off: 'No extra reasoning',
  minimal: 'A quick moment of thought',
  low: 'Light reasoning',
  medium: 'Balanced reasoning',
  high: 'Deep reasoning',
  xhigh: 'Extra deep reasoning',
  max: 'Maximum reasoning effort',
};
