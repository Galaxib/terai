param(
  [string]$Provider = "",
  [switch]$Check
)
# Interactive sign-in helper for pi (opened by the TerAI installer or the app).
$ErrorActionPreference = 'Continue'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch { }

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
  @{
    id = 'opencode-go'; name = 'OpenCode Go'; apiKey = $true; oauth = $false
    hint = 'Create a Go plan API key at https://opencode.ai. Choose OpenCode Zen instead for pay-as-you-go credits.'
  },
  @{
    id = 'opencode'; name = 'OpenCode Zen'; apiKey = $true; oauth = $false
    hint = 'Create a Zen API key at https://opencode.ai. Choose OpenCode Go instead if you have a Go subscription.'
  },
  @{
    id = 'anthropic'; name = 'Anthropic (Claude)'; apiKey = $true; oauth = $true
    hint = 'Create an Anthropic API key at https://console.anthropic.com.'
  },
  @{
    id = 'openai'; name = 'OpenAI'; apiKey = $true; oauth = $true
    hint = 'Create an OpenAI API key at https://platform.openai.com.'
  },
  @{
    id = 'google'; name = 'Google Gemini'; apiKey = $true; oauth = $false
    hint = 'Create a Gemini API key at https://aistudio.google.com/apikey.'
  },
  @{
    id = 'openrouter'; name = 'OpenRouter'; apiKey = $true; oauth = $true
    hint = 'Create an OpenRouter API key at https://openrouter.ai/keys.'
  },
  @{
    id = 'deepseek'; name = 'DeepSeek'; apiKey = $true; oauth = $false
    hint = 'Create a DeepSeek API key at https://platform.deepseek.com.'
  },
  @{
    id = 'xai'; name = 'xAI (Grok)'; apiKey = $true; oauth = $true
    hint = 'Create an xAI API key at https://console.x.ai.'
  },
  @{
    id = 'kimi-coding'; name = 'Kimi for Coding'; apiKey = $true; oauth = $true
    hint = 'Create a Kimi for Coding API key at https://platform.moonshot.ai.'
  },
  @{
    id = 'zai'; name = 'Z.AI Coding Plan'; apiKey = $true; oauth = $false
    hint = 'Create a Z.AI Coding Plan API key at https://z.ai.'
  },
  @{
    id = 'github-copilot'; name = 'GitHub Copilot'; apiKey = $true; oauth = $true
    hint = 'Account sign-in is recommended for GitHub Copilot.'
  }
)

if ($Check) {
  Write-Host ("  pi: " + $piCmd)
  Write-Host ("  Providers: " + (($providers | ForEach-Object { $_.id }) -join ', '))
  exit 0
}

function Get-AuthFilePath {
  return (Join-Path (Join-Path (Join-Path $env:USERPROFILE '.pi') 'agent') 'auth.json')
}

function Read-AuthCredential([string]$ProviderId) {
  try {
    $path = Get-AuthFilePath
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    $auth = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $prop = $auth.PSObject.Properties[$ProviderId]
    if ($prop) { return $prop.Value }
  } catch { }
  return $null
}

function Normalize-StoredApiKey([string]$ProviderId) {
  try {
    $path = Get-AuthFilePath
    if (-not (Test-Path -LiteralPath $path)) { return }
    $auth = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $prop = $auth.PSObject.Properties[$ProviderId]
    if (-not $prop) { return }
    $cred = $prop.Value
    if ($cred.type -eq 'api_key' -and $cred.key -is [string] -and -not $cred.key.StartsWith('!')) {
      $trimmed = $cred.key.Trim()
      if ($trimmed -ne $cred.key) {
        $cred.key = $trimmed
        $json = $auth | ConvertTo-Json -Depth 20
        [System.IO.File]::WriteAllText($path, $json, (New-Object System.Text.UTF8Encoding($false)))
        Write-Host "  Removed surrounding whitespace from the API key." -ForegroundColor Yellow
      }
    }
  } catch { }
}

function Test-ProviderCredential([string]$ProviderId, [string]$Key) {
  $url = ''
  $headers = @{ Accept = 'application/json' }
  switch ($ProviderId) {
    'opencode-go' {
      $url = 'https://opencode.ai/zen/go/v1/models'
      $headers['Authorization'] = "Bearer $Key"
    }
    'opencode' {
      $url = 'https://opencode.ai/zen/v1/models'
      $headers['Authorization'] = "Bearer $Key"
    }
    'anthropic' {
      $url = 'https://api.anthropic.com/v1/models'
      $headers['x-api-key'] = $Key
      $headers['anthropic-version'] = '2023-06-01'
    }
    'openai' {
      $url = 'https://api.openai.com/v1/models'
      $headers['Authorization'] = "Bearer $Key"
    }
    'google' {
      $url = 'https://generativelanguage.googleapis.com/v1beta/models'
      $headers['x-goog-api-key'] = $Key
    }
    'openrouter' {
      $url = 'https://openrouter.ai/api/v1/key'
      $headers['Authorization'] = "Bearer $Key"
    }
    'deepseek' {
      $url = 'https://api.deepseek.com/models'
      $headers['Authorization'] = "Bearer $Key"
    }
    'xai' {
      $url = 'https://api.x.ai/v1/models'
      $headers['Authorization'] = "Bearer $Key"
    }
    'kimi-coding' {
      $url = 'https://api.kimi.com/coding/v1/models'
      $headers['Authorization'] = "Bearer $Key"
    }
    'zai' {
      $url = 'https://api.z.ai/api/coding/paas/v4/models'
      $headers['Authorization'] = "Bearer $Key"
    }
    default {
      return @{ status = 'skipped'; detail = '' }
    }
  }
  try {
    $request = [System.Net.HttpWebRequest]::Create($url)
    $request.Method = 'GET'
    $request.Timeout = 15000
    $request.ReadWriteTimeout = 15000
    $request.UserAgent = 'TerAI-setup'
    $request.Accept = 'application/json'
    foreach ($name in $headers.Keys) {
      if ($name -ieq 'Accept') { continue }
      $request.Headers[$name] = $headers[$name]
    }
    $resp = $request.GetResponse()
    $code = [int]$resp.StatusCode
    try { $resp.Close() } catch { }
    if ($code -ge 200 -and $code -lt 300) {
      return @{ status = 'valid'; detail = '' }
    }
    return @{ status = 'unreachable'; detail = ("HTTP " + $code) }
  } catch [System.Net.WebException] {
    $resp = $null
    try { $resp = $_.Exception.Response } catch { }
    if ($null -eq $resp) {
      return @{ status = 'unreachable'; detail = [string]$_.Exception.Message }
    }
    $code = 0
    try { $code = [int]$resp.StatusCode } catch { }
    $body = ''
    try {
      $stream = $resp.GetResponseStream()
      if ($stream) {
        $reader = New-Object System.IO.StreamReader($stream)
        $body = $reader.ReadToEnd()
        $reader.Close()
      }
    } catch { }
    $message = ''
    if ($body) {
      try {
        $obj = $body | ConvertFrom-Json
        if ($obj.error) {
          if ($obj.error.message) { $message = [string]$obj.error.message }
          elseif ($obj.error -is [string]) { $message = [string]$obj.error }
          elseif ($obj.error.code) { $message = [string]$obj.error.code }
        } elseif ($obj.message) {
          $message = [string]$obj.message
        }
      } catch {
        $message = ($body -replace '\s+', ' ').Trim()
        if ($message.Length -gt 200) { $message = $message.Substring(0, 200) }
      }
    }
    $detail = "HTTP $code"
    if ($message) { $detail = "$detail - $message" }
    if ($code -eq 400 -or $code -eq 401 -or $code -eq 403) {
      return @{ status = 'invalid'; detail = $detail }
    }
    return @{ status = 'unreachable'; detail = $detail }
  } catch {
    return @{ status = 'unreachable'; detail = [string]$_.Exception.Message }
  }
}

function Test-StoredCredential([string]$ProviderId) {
  $cred = Read-AuthCredential $ProviderId
  if (-not $cred) {
    return @{ status = 'missing'; detail = 'No credential was saved.' }
  }
  if ($cred.type -ne 'api_key') {
    return @{ status = 'skipped'; detail = 'account sign-in completed' }
  }
  $key = [string]$cred.key
  if (-not $key) {
    return @{ status = 'invalid'; detail = 'The saved key is empty.' }
  }
  if ($key.StartsWith('!')) {
    return @{ status = 'skipped'; detail = 'external key command' }
  }
  return Test-ProviderCredential $ProviderId $key
}

$code = 1
while ($true) {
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

  $entry = $providers | Where-Object { $_.id -ieq $Provider } | Select-Object -First 1
  if (-not $entry) {
    $entry = @{ id = $Provider; name = $Provider; apiKey = $false; oauth = $false; hint = '' }
  }

  $method = 'default'
  if ($entry.apiKey -and $entry.oauth) {
    Write-Host ""
    Write-Host ("  How do you want to sign in to " + $entry.name + "?")
    Write-Host "   1) Browser / account sign-in"
    Write-Host "   2) Paste an API key"
    $methodChoice = (Read-Host "  Choose 1 or 2 [2]").Trim()
    if ($methodChoice -eq '1') { $method = 'oauth' } else { $method = 'apikey' }
  } elseif ($entry.apiKey) {
    $method = 'apikey'
  } elseif ($entry.oauth) {
    $method = 'oauth'
  }

  Write-Host ""
  Write-Host ("  Signing in to " + $entry.name + "...") -ForegroundColor Cyan
  if ($method -eq 'apikey' -and $entry.hint) {
    Write-Host ("  " + $entry.hint)
  }
  Write-Host "  Follow the prompts below. API key input is hidden."
  Write-Host ""

  if ($method -eq 'apikey') {
    & $piCmd auth login $Provider --api-key
  } else {
    & $piCmd auth login $Provider
  }
  $code = $LASTEXITCODE

  if ($code -ne 0) {
    Write-Host ""
    Write-Host ("  Sign-in did not complete (exit " + $code + ").") -ForegroundColor Yellow
    if ($method -eq 'oauth') {
      $tryKey = Read-Host "  Try again with an API key instead? [y/N]"
      if ($tryKey -match '^[Yy]') {
        & $piCmd auth login $Provider --api-key
        $code = $LASTEXITCODE
        if ($code -eq 0) { $method = 'apikey' }
      }
    }
    if ($code -ne 0) {
      $retry = Read-Host "  Try again? [Y/n]"
      if ($retry -match '^[Nn]') { break }
      continue
    }
  }

  if ($method -eq 'apikey' -or $method -eq 'default') {
    Normalize-StoredApiKey $Provider
    $verify = Test-StoredCredential $Provider
    if ($verify.status -eq 'invalid' -or $verify.status -eq 'missing') {
      Write-Host ""
      Write-Host ("  " + $entry.name + " rejected this credential: " + $verify.detail) -ForegroundColor Red
      Write-Host "  Check that you selected the right provider and pasted the full API key."
      if ($entry.hint) { Write-Host ("  " + $entry.hint) }
      $next = (Read-Host "  [R]etry this provider / [C]hoose another provider / [Q]uit [R]").Trim()
      if ($next -match '^[Qq]') {
        try { & $piCmd auth logout $Provider | Out-Null } catch { }
        $code = 1
        break
      }
      if ($next -match '^[Cc]') {
        try { & $piCmd auth logout $Provider | Out-Null } catch { }
        $Provider = ''
        $code = 1
        continue
      }
      $code = 1
      continue
    } elseif ($verify.status -eq 'unreachable') {
      Write-Host ""
      Write-Host ("  The key was saved, but " + $entry.name + " could not be reached to verify it: " + $verify.detail) -ForegroundColor Yellow
      Write-Host "  Check your internet connection; TerAI will try the key again when you send a message."
    } elseif ($verify.status -eq 'valid') {
      Write-Host ""
      Write-Host ("  Connected successfully - the API key was verified with " + $entry.name + ".") -ForegroundColor Green
    } else {
      Write-Host ""
      Write-Host "  Credentials saved." -ForegroundColor Green
    }
  } else {
    $stored = Read-AuthCredential $Provider
    if (-not $stored) {
      Write-Host ""
      Write-Host "  Sign-in finished, but no credential was saved." -ForegroundColor Red
      $retry = Read-Host "  Try again? [Y/n]"
      if ($retry -match '^[Nn]') { break }
      continue
    }
    Write-Host ""
    Write-Host "  Signed in successfully." -ForegroundColor Green
  }

  if ($code -eq 0) {
    Write-Host "  Return to TerAI and press Refresh (or reopen the app)."
  }
  break
}

if ($code -ne 0) {
  Write-Host ""
  Write-Host "  Sign-in was not completed. You can open this helper again from TerAI (Sign in to pi...)"
  Write-Host "  or sign in from a terminal with:  pi auth login <provider>"
}
Write-Host ""
Read-Host "  Press Enter to close"
if ($code -eq 0) { exit 0 } else { exit 1 }
