// TerAI bridge for Wcowin/pi-claude-rewind (MIT).
// The upstream extension snapshots the workspace before each prompt and restores
// the matching snapshot when Pi's session tree navigates to a user message.
// TerAI talks to Pi over RPC, which has no terminal /tree picker, so this adds a
// small command that performs the tree navigation and returns the prompt text to
// the app's composer.
import upstream from './upstream.ts';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

function targetPromptText(ctx: any, targetId: string): string | undefined {
  const entry = ctx.sessionManager?.getEntry?.(targetId);
  if (!entry || entry.type !== 'message' || entry.message?.role !== 'user') return undefined;
  const content = entry.message.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return undefined;
  const text = content
    .filter((part: any) => part?.type === 'text' && typeof part.text === 'string')
    .map((part: any) => part.text)
    .join('\n');
  return text || undefined;
}

export default function teraiClaudeRewind(pi: ExtensionAPI): void {
  upstream(pi);

  // Pi keeps the session-tree leaf in memory only. Without a persisted marker,
  // closing/reopening the app after a rewind would resume at the old branch tip
  // (whose workspace files were already restored). Append an ignored custom entry
  // at the new leaf so reopening keeps the rewound position. Upstream ignores
  // custom entries whose kind is not "checkpoint".
  pi.on('session_tree', async (event) => {
    try {
      pi.appendEntry('claude-rewind', {
        version: 2,
        kind: 'rewind-navigation',
        leafId: event.newLeafId ?? null,
        timestamp: new Date().toISOString(),
      });
    } catch {
      /* best-effort persistence */
    }
  });

  pi.registerCommand('terai-rewind-to', {
    description: 'Rewind conversation and files to before a message',
    handler: async (args, ctx) => {
      const targetId = args.trim();
      if (!targetId) {
        ctx.ui.notify('No message selected to rewind to.', 'error');
        return;
      }
      // RPC's command-context navigateTree only returns { cancelled }, so capture
      // the selected prompt text before navigating and hand it to the composer.
      const promptText = targetPromptText(ctx, targetId);
      try {
        const result = await ctx.navigateTree(targetId, { summarize: false });
        if (!result.cancelled && typeof promptText === 'string') {
          ctx.ui.setEditorText(promptText);
        }
      } catch (error) {
        ctx.ui.notify(`Rewind failed: ${error instanceof Error ? error.message : String(error)}`, 'error');
      }
    },
  });
}
