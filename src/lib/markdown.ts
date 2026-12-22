import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import bash from 'highlight.js/lib/languages/bash';
import shell from 'highlight.js/lib/languages/shell';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import markdownLang from 'highlight.js/lib/languages/markdown';
import rust from 'highlight.js/lib/languages/rust';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import java from 'highlight.js/lib/languages/java';
import csharp from 'highlight.js/lib/languages/csharp';
import powershell from 'highlight.js/lib/languages/powershell';
import sql from 'highlight.js/lib/languages/sql';
import yaml from 'highlight.js/lib/languages/yaml';
import go from 'highlight.js/lib/languages/go';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import plaintext from 'highlight.js/lib/languages/plaintext';

const LANGUAGES: Record<string, any> = {
  javascript,
  typescript,
  python,
  bash,
  shell,
  json,
  xml,
  css,
  markdown: markdownLang,
  rust,
  c,
  cpp,
  java,
  csharp,
  powershell,
  sql,
  yaml,
  go,
  diff,
  dockerfile,
  plaintext,
};
for (const [name, def] of Object.entries(LANGUAGES)) {
  hljs.registerLanguage(name, def);
}

const ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  sh: 'bash',
  zsh: 'bash',
  html: 'xml',
  svg: 'xml',
  vue: 'xml',
  md: 'markdown',
  yml: 'yaml',
  ps1: 'powershell',
  pwsh: 'powershell',
  cs: 'csharp',
  'c++': 'cpp',
  cc: 'cpp',
  h: 'c',
  hpp: 'cpp',
  text: 'plaintext',
  txt: 'plaintext',
  console: 'bash',
  shellscript: 'bash',
  golang: 'go',
};

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});

md.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx];
  const info = (token.info || '').trim();
  const rawLang = info.split(/\s+/)[0].toLowerCase();
  const lang = ALIASES[rawLang] || rawLang;
  const raw = token.content.replace(/\n$/, '');

  let highlighted: string;
  if (lang && hljs.getLanguage(lang)) {
    try {
      highlighted = hljs.highlight(raw, { language: lang, ignoreIllegals: true }).value;
    } catch {
      highlighted = escapeHtml(raw);
    }
  } else if (raw.includes('\n') && /\b(function|const|let|class|def|import|return|SELECT|fn )\b/.test(raw)) {
    try {
      highlighted = hljs.highlightAuto(raw, ['typescript', 'javascript', 'python', 'json', 'bash', 'rust']).value;
    } catch {
      highlighted = escapeHtml(raw);
    }
  } else {
    highlighted = escapeHtml(raw);
  }

  return (
    `<div class="codeblock">` +
    `<div class="codeblock-head"><span class="codeblock-lang">${escapeHtml(lang || 'text')}</span>` +
    `<button class="codeblock-copy" type="button" data-copy-code>Copy</button></div>` +
    `<pre><code class="hljs">${highlighted}</code></pre>` +
    `</div>`
  );
};

const defaultLinkOpen =
  md.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('data-link', '');
  tokens[idx].attrSet('rel', 'noreferrer noopener');
  return defaultLinkOpen(tokens, idx, options, env, self);
};

const defaultImage =
  md.renderer.rules.image ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

md.renderer.rules.image = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('loading', 'lazy');
  tokens[idx].attrSet('data-md-image', '');
  return defaultImage(tokens, idx, options, env, self);
};

// Wrap tables so wide tables scroll horizontally instead of squeezing cells.
const defaultTableOpen =
  md.renderer.rules.table_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.table_open = (tokens, idx, options, env, self) =>
  `<div class="md-table-wrap">${defaultTableOpen(tokens, idx, options, env, self)}`;
const defaultTableClose =
  md.renderer.rules.table_close ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.table_close = (tokens, idx, options, env, self) =>
  `${defaultTableClose(tokens, idx, options, env, self)}</div>`;

export function renderMarkdown(text: string): string {
  try {
    return md.render(text ?? '');
  } catch {
    return `<p>${escapeHtml(text ?? '')}</p>`;
  }
}
