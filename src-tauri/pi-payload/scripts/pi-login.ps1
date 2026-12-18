param(
  [string]$Provider = "",
  [switch]$Check
)
# Interactive sign-in helper for pi (opened by the TerAI installer or the app).
$ErrorActionPreference = 'Continue'

$piCmd = Join-Path $env:USERPROFILE '.pi\agent\bin\pi.cmd'
if (-not (Test-Path $piCmd)) {
  $cmd = Get-Command pi.cmd -CommandType Application -ErrorAction SilentlyContinue
  if (-not $cmd) { $cmd = Get-Command pi -ErrorAction SilentlyContinue }
  if ($cmd) { $piCmd = $cmd.Source }
}

Write-Host ""
Write-Host "  TerAI - pi sign-in" -ForegroundColor White
Write-Host "  --------------------"
if (-not $piCmd -or -not (Test-Path $piCmd)) {
  Write-Host "  pi was not found on this computer." -ForegroundColor Yellow
  Write-Host "  Reinstall TerAI, or install pi from https://pi.dev and run: pi auth login <provider>"
  Read-Host "  Press Enter to close"
  exit 1
}

$providers = @(
  @{ id = 'opencode-go';    name = 'OpenCode Go / Zen (account or API key)' },
  @{ id = 'anthropic';      name = 'Anthropic (Claude)' },
  @{ id = 'openai';         name = 'OpenAI' },
  @{ id = 'google';         name = 'Google Gemini' },
  @{ id = 'openrouter';     name = 'OpenRouter' },
  @{ id = 'github-copilot'; name = 'GitHub Copilot' },
  @{ id = 'deepseek';       name = 'DeepSeek' },
  @{ id = 'xai';            name = 'xAI (Grok)' },
  @{ id = 'kimi-coding';    name = 'Kimi for Coding' },
  @{ id = 'zai';            name = 'Z.AI Coding Plan' }
)

if ($Check) {
  Write-Host ("  pi: " + $piCmd)
  Write-Host ("  Providers: " + (($providers | ForEach-Object { $_.id }) -join ', '))
  exit 0
}

if (-not $Provider) {
  Write-Host ""
  Write-Host "  Choose the account to sign in with:"
  for ($i = 0; $i -lt $providers.Count; $i++) {
    Write-Host ("   {0,2}) {1}  [{2}]" -f ($i + 1), $providers[$i].name, $providers[$i].id)
  }
  Write-Host "    o) Other (type a provider id)"
  Write-Host ""
  $choice = (Read-Host "  Number or provider id").Trim()
  if ($choice -match '^\d+$') {
    $idx = [int]$choice - 1
    if ($idx -lt 0 -or $idx -ge $providers.Count) {
      Write-Host "  Invalid choice."
      Read-Host "  Press Enter to close"
      exit 1
    }
    $Provider = $providers[$idx].id
  } elseif ($choice -ieq 'o') {
    $Provider = (Read-Host "  Provider id").Trim()
  } else {
    $Provider = $choice
  }
}
if (-not $Provider) { exit 1 }

Write-Host ""
Write-Host ("  Signing in to " + $Provider + "...") -ForegroundColor Cyan
Write-Host "  Follow the prompts below. Browser sign-in opens a page; API key input is hidden."
Write-Host ""
& $piCmd auth login $Provider
$code = $LASTEXITCODE
if ($code -ne 0) {
  Write-Host ""
  Write-Host ("  Sign-in did not complete (exit " + $code + ").") -ForegroundColor Yellow
  $tryKey = Read-Host "  Try again with an API key instead? [y/N]"
  if ($tryKey -match '^[Yy]') {
    & $piCmd auth login $Provider --api-key
    $code = $LASTEXITCODE
  }
}
if ($code -eq 0) {
  Write-Host ""
  Write-Host "  Signed in successfully." -ForegroundColor Green
  Write-Host "  Return to TerAI and press Refresh (or reopen the app)."
} else {
  Write-Host ""
  Write-Host "  Sign-in was not completed. You can open this helper again from TerAI (Sign in to pi...)"
  Write-Host "  or sign in from a terminal with:  pi auth login <provider>"
}
Write-Host ""
Read-Host "  Press Enter to close"
