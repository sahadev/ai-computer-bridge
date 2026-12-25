import { psArray, psSingleQuote, withTokenQuery } from '../escape.mjs'

export const platform = 'win32'
export const label = 'Windows'
export const capabilities = [
  'powershell',
  'screenshot',
  'preflight',
  'test',
  'install-env',
  'install-artifact',
  'fetch-artifact',
  'put-artifact',
]
export const defaultLabels = ['lan', 'windows']

const capabilitiesLiteral = psArray(capabilities)

function authPrelude(token) {
  return [
    "$ErrorActionPreference='Stop'",
    `$token='${psSingleQuote(token || '')}'`,
    '$headers=@{}',
    'if($token){ $headers[\'X-AIBridge-Token\']=$token }',
  ]
}

export function buildAgentScript({ baseUrl, token, labels = defaultLabels }) {
  const labelsLiteral = psArray(Array.isArray(labels) && labels.length ? labels : defaultLabels)
  return [
    "$ErrorActionPreference='Stop'",
    `$u='${psSingleQuote(baseUrl)}'`,
    `$token='${psSingleQuote(token || '')}'`,
    '$headers=@{}',
    'if($token){ $headers[\'X-AIBridge-Token\']=$token }',
    "$stateDir=Join-Path $env:LOCALAPPDATA 'AIBridge'",
    'New-Item -ItemType Directory -Force -Path $stateDir | Out-Null',
    "$idFile=Join-Path $stateDir 'agent-id'",
    'if(Test-Path -LiteralPath $idFile){ $agentId=(Get-Content -Raw -LiteralPath $idFile).Trim() } else { $agentId=("{0}-{1}-{2}" -f $env:COMPUTERNAME,$env:USERNAME,[guid]::NewGuid().ToString(\'N\')); Set-Content -LiteralPath $idFile -Value $agentId -Encoding UTF8 }',
    `$labels=${labelsLiteral}`,
    `$caps=${capabilitiesLiteral}`,
    "$registerBody=@{agentId=$agentId;platform='win32';platformLabel='Windows';username=$env:USERNAME;computerName=$env:COMPUTERNAME;osVersion=[Environment]::OSVersion.VersionString;arch=$env:PROCESSOR_ARCHITECTURE;capabilities=$caps;labels=$labels;baseUrl=$u;startedAt=(Get-Date).ToString('o')} | ConvertTo-Json -Depth 5",
    'while($true){',
    '  try { Invoke-RestMethod -Method Post -Uri "$u/api/agent/register" -Headers $headers -ContentType "application/json" -Body $registerBody | Out-Null; break }',
    '  catch { Write-Warning $_.Exception.Message; Start-Sleep -Seconds 2 }',
    '}',
    'Write-Host "AI Computer Bridge Agent 已连接：$agentId" -ForegroundColor Green',
    "Write-Host '通过局域网控制这台电脑时，请保持此窗口打开。'",
    'function Stop-AgentProcess($proc){',
    '  try { & taskkill.exe /PID $($proc.Id) /T /F | Out-Null } catch { try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { } }',
    '}',
    'function Invoke-AgentCommand($command) {',
    '  $exit=0',
    "  $stdout=''",
    "  $stderr=''",
    '  try {',
    "    $safeId=([string]$command.id) -replace '[^A-Za-z0-9_.-]','_'",
    '    $prefix=Join-Path $env:TEMP "aibridge-agent-$safeId"',
    '    $scriptPath="$prefix.ps1"',
    '    $outPath="$prefix.out.log"',
    '    $errPath="$prefix.err.log"',
    '    Remove-Item $scriptPath,$outPath,$errPath -ErrorAction SilentlyContinue',
    "    $utf8Header = '$OutputEncoding = New-Object System.Text.UTF8Encoding($false)' + [Environment]::NewLine + '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)' + [Environment]::NewLine",
    '    Set-Content -Path $scriptPath -Value ($utf8Header + [string]$command.script) -Encoding UTF8',
    '    $timeoutMs=1800000',
    "    if($command.PSObject.Properties.Name -contains 'timeoutMs'){ $timeoutMs=[int]$command.timeoutMs }",
    '    if($timeoutMs -lt 1000){ $timeoutMs=1800000 }',
    "    $proc=Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$scriptPath) -RedirectStandardOutput $outPath -RedirectStandardError $errPath -PassThru",
    '    $cancelled=$false',
    '    $timedOut=$false',
    '    function Read-AgentLogSnapshot {',
    '      $parts=@()',
    '      if(Test-Path $outPath){ $parts += (Get-Content -Raw -Path $outPath -ErrorAction SilentlyContinue) }',
    '      if($stderr){ $parts += $stderr }',
    '      if(Test-Path $errPath){ $parts += (Get-Content -Raw -Path $errPath -ErrorAction SilentlyContinue) }',
    '      $snapshot=($parts -join [Environment]::NewLine).Trim()',
    '      if($snapshot -and $snapshot.Length -gt 200000){$snapshot=$snapshot.Substring($snapshot.Length-200000)}',
    '      return $snapshot',
    '    }',
    '    function Send-AgentProgress([string]$snapshot) {',
    "      $progressBody=@{agentId=$agentId;commandId=$command.id;log=$snapshot}|ConvertTo-Json -Depth 5",
    '      try {',
    '        $response=Invoke-RestMethod -Method Post -Uri "$u/api/agent/progress" -Headers $headers -ContentType \'application/json\' -Body $progressBody',
    '        return (($null -ne $response) -and ($response.cancel -eq $true))',
    '      } catch { return $false }',
    '    }',
    '    $deadline=[DateTime]::UtcNow.AddMilliseconds($timeoutMs)',
    '    while(-not $proc.HasExited){',
    '      if([DateTime]::UtcNow -ge $deadline){',
    '        Stop-AgentProcess $proc',
    '        $exit=124',
    '        $timedOut=$true',
    '        $stderr="AI Computer Bridge 命令在 $([Math]::Round($timeoutMs / 1000)) 秒后超时。"',
    '        break',
    '      }',
    '      Start-Sleep -Seconds 3',
    '      $snapshot=Read-AgentLogSnapshot',
    '      if(Send-AgentProgress $snapshot){',
    '        Stop-AgentProcess $proc',
    '        $exit=130',
    '        $cancelled=$true',
    "        $stderr='AI Computer Bridge 命令已取消。'",
    '        break',
    '      }',
    '    }',
    '    if($cancelled -or $timedOut){ try { $proc.WaitForExit(5000) | Out-Null } catch { } }',
    '    if($proc.HasExited -and -not $cancelled -and -not $timedOut){ $exit=$proc.ExitCode }',
    '    if(Test-Path $outPath){ $stdout=Get-Content -Raw -Path $outPath -ErrorAction SilentlyContinue }',
    '    if(Test-Path $errPath){ $stderr=($stderr + [Environment]::NewLine + (Get-Content -Raw -Path $errPath -ErrorAction SilentlyContinue)).Trim() }',
    '  } catch {',
    '    $stderr=$_.Exception.ToString()',
    '    $exit=1',
    '  }',
    '  $log=($stdout + [Environment]::NewLine + $stderr).Trim()',
    '  if($log -and $log.Length -gt 200000){$log=$log.Substring($log.Length-200000)}',
    '  if($log){Write-Host $log}',
    "  $body=@{agentId=$agentId;commandId=$command.id;exitCode=$exit;log=$log}|ConvertTo-Json -Depth 5",
    '  try { Invoke-RestMethod -Method Post -Uri "$u/api/agent/result" -Headers $headers -ContentType \'application/json\' -Body $body | Out-Null } catch { }',
    '}',
    'while($true){',
    '  try {',
    '    $next=Invoke-RestMethod -Method Get -Uri "$u/api/agent/next?agentId=$agentId" -Headers $headers',
    '    if($next -and $next.id){ Write-Host "正在运行任务：$($next.title)" -ForegroundColor Cyan; Invoke-AgentCommand $next }',
    '  } catch { Write-Warning $_.Exception.Message }',
    '  Start-Sleep -Seconds 2',
    '}',
  ].join('\n')
}

export function buildAgentCommand({ baseUrl, token }) {
  const url = withTokenQuery(`${baseUrl}/run_agent.ps1`, token)
  return `$ErrorActionPreference='Stop'; try { Set-ExecutionPolicy -Scope Process Bypass -Force; $p=Join-Path $env:TEMP 'aibridge-agent.ps1'; Invoke-WebRequest '${psSingleQuote(url)}' -UseBasicParsing -OutFile $p; & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $p } catch { Write-Host 'AI Computer Bridge Agent 运行失败：' -ForegroundColor Red; Write-Host $_.Exception.ToString(); Read-Host '按 Enter 关闭窗口' }`
}

export function buildInstallEnvCommand({ baseUrl, token }) {
  const url = withTokenQuery(`${baseUrl}/run_install_env.ps1`, token)
  return `Set-ExecutionPolicy -Scope Process Bypass -Force; irm '${psSingleQuote(url)}' | iex`
}

function testScript() {
  return ['hostname', 'whoami', '$PSVersionTable.PSVersion.ToString()', 'Get-Location'].join('\n')
}

function preflightScript() {
  return [
    'Write-Host "== 系统 =="',
    'Write-Host ("OS: {0}" -f [Environment]::OSVersion.VersionString)',
    'Write-Host ("Arch: {0}" -f $env:PROCESSOR_ARCHITECTURE)',
    'Write-Host ("User: {0}@{1}" -f $env:USERNAME, $env:COMPUTERNAME)',
    'Write-Host ("PowerShell: {0}" -f $PSVersionTable.PSVersion.ToString())',
    'Write-Host ""',
    'Write-Host "== 命令 =="',
    '$commands = "winget", "git", "ssh", "ssh-keygen", "node", "corepack", "pnpm", "python", "py", "rustup", "cargo", "curl.exe"',
    'foreach($name in $commands){ $cmd = Get-Command $name -ErrorAction SilentlyContinue; if($cmd){ Write-Host "$name => $($cmd.Source)" } else { Write-Host "$name => 缺失" } }',
    'Write-Host ""',
    'Write-Host "== 环境 =="',
    'Write-Host ("TEMP: {0}" -f $env:TEMP)',
    'Write-Host ("LOCALAPPDATA: {0}" -f $env:LOCALAPPDATA)',
  ].join('\n')
}

function screenshotScript({ jobId, baseUrl, token }) {
  const tokenLiteral = psSingleQuote(token || '')
  return [
    "$ErrorActionPreference='Stop'",
    `$u='${psSingleQuote(baseUrl)}'`,
    `$jobId='${psSingleQuote(jobId)}'`,
    `$token='${tokenLiteral}'`,
    "$dir=Join-Path $env:TEMP 'AIBridgeScreenshots'",
    'New-Item -ItemType Directory -Force -Path $dir | Out-Null',
    "$timestamp=Get-Date -Format 'yyyyMMdd-HHmmss'",
    '$file=Join-Path $dir ("aibridge-screenshot-$timestamp.png")',
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '$bounds=[System.Windows.Forms.SystemInformation]::VirtualScreen',
    '$bitmap=New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height',
    '$graphics=[System.Drawing.Graphics]::FromImage($bitmap)',
    'try { $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bounds.Size); $bitmap.Save($file, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $graphics.Dispose(); $bitmap.Dispose() }',
    'Write-Host ("截图已生成：{0}（{1:n0} 字节）" -f $file, (Get-Item $file).Length)',
    '$name=[Uri]::EscapeDataString((Split-Path -Leaf $file))',
    '$uri = "$u/api/agent/screenshot-upload?jobId=" + [Uri]::EscapeDataString($jobId) + "&filename=" + $name',
    '$headers=@{}; if($token){ $headers["X-AIBridge-Token"]=$token }',
    'if(Get-Command curl.exe -ErrorAction SilentlyContinue){',
    '  & curl.exe --fail --silent --show-error --request POST --connect-timeout 30 --max-time 300 --header "Content-Type: image/png" --header "X-AIBridge-Token: $token" --data-binary "@$file" $uri | Out-Null',
    '  if($LASTEXITCODE -ne 0){ throw "curl.exe 上传截图失败，退出码为 $LASTEXITCODE" }',
    '} else { Invoke-WebRequest -UseBasicParsing -TimeoutSec 300 -Method Post -Uri $uri -InFile $file -ContentType "image/png" -Headers $headers | Out-Null }',
    'Write-Host "截图已上传。"',
  ].join('\n')
}

function fetchArtifactScript({ remotePath, baseUrl, token }) {
  return [
    "$ErrorActionPreference='Stop'",
    `$u='${psSingleQuote(baseUrl)}'`,
    `$src='${psSingleQuote(remotePath)}'`,
    `$token='${psSingleQuote(token || '')}'`,
    "if(-not (Test-Path -LiteralPath $src -PathType Leaf)){ Write-Error \"找不到文件：$src\"; exit 1 }",
    '$name=[IO.Path]::GetFileName($src)',
    "$name=($name -replace '[^A-Za-z0-9._-]','_')",
    "if(-not $name){ $name='artifact.bin' }",
    '$size=(Get-Item -LiteralPath $src).Length',
    'Write-Host "正在上传产物：$src（$size 字节）"',
    '$uri = "$u/api/agent/artifact-upload?filename=" + [Uri]::EscapeDataString($name)',
    '$headers=@{}; if($token){ $headers["X-AIBridge-Token"]=$token }',
    'if(Get-Command curl.exe -ErrorAction SilentlyContinue){',
    '  & curl.exe --fail --silent --show-error --request POST --connect-timeout 30 --max-time 3600 --header "Content-Type: application/octet-stream" --header "X-AIBridge-Token: $token" --data-binary "@$src" $uri | Out-Null',
    '  if($LASTEXITCODE -ne 0){ throw "curl.exe 上传产物失败，退出码为 $LASTEXITCODE" }',
    '} else { Invoke-WebRequest -UseBasicParsing -TimeoutSec 3600 -Method Post -Uri $uri -InFile $src -ContentType "application/octet-stream" -Headers $headers | Out-Null }',
    'Write-Host "产物已上传到控制面。"',
  ].join('\n')
}

function putArtifactScript({ artifactName, remotePath, sha256, baseUrl, token }) {
  const checksum = String(sha256 || '').trim().toLowerCase()
  const lines = [
    "$ErrorActionPreference='Stop'",
    `$u='${psSingleQuote(baseUrl)}'`,
    `$token='${psSingleQuote(token || '')}'`,
    `$dest='${psSingleQuote(remotePath)}'`,
    `$name='${psSingleQuote(artifactName)}'`,
    '$headers=@{}; if($token){ $headers["X-AIBridge-Token"]=$token }',
    '$uri = "$u/artifacts/" + [Uri]::EscapeDataString($name)',
    '$parent=Split-Path -Parent $dest',
    'if($parent){ New-Item -ItemType Directory -Force -Path $parent | Out-Null }',
    '$tmp = $dest + ".aibridge-tmp." + $PID',
    'Write-Host "正在下载文件到远端：$dest"',
    'Invoke-WebRequest -UseBasicParsing -TimeoutSec 3600 -Uri $uri -Headers $headers -OutFile $tmp',
  ]
  if (checksum) {
    lines.push(
      `$expected='${psSingleQuote(checksum)}'`,
      'if(-not (Get-Command Get-FileHash -ErrorAction SilentlyContinue)){ throw "缺少 Get-FileHash，无法校验 sha256" }',
      '$actual=(Get-FileHash -Algorithm SHA256 -LiteralPath $tmp).Hash.ToLower()',
      'if($actual -ne $expected){ Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue; throw "sha256 校验失败：期望 $expected，实际 $actual" }',
    )
  }
  lines.push('Move-Item -LiteralPath $tmp -Destination $dest -Force', 'Write-Host "文件已写入：$dest"')
  return lines.join('\n')
}

function installEnvScript({ baseUrl, token }) {
  return [
    "$ErrorActionPreference='Stop'",
    `$u='${psSingleQuote(baseUrl)}'`,
    `$token='${psSingleQuote(token || '')}'`,
    '$headers=@{}; if($token){ $headers[\'X-AIBridge-Token\']=$token }',
    "$p=Join-Path $env:TEMP 'aibridge-install_windows_build_env.ps1'",
    'Invoke-WebRequest -UseBasicParsing -Uri "$u/scripts/install_windows_build_env.ps1" -Headers $headers -OutFile $p',
    '& powershell -NoProfile -ExecutionPolicy Bypass -File $p',
    'if($LASTEXITCODE -ne 0){ exit $LASTEXITCODE }',
  ].join('\n')
}

function installArtifactScript({ baseUrl, token, artifact }) {
  if (!artifact) throw new Error('没有可用的安装构建产物（artifacts 目录需要 .exe 或 .msi）')
  return [
    "$ErrorActionPreference='Stop'",
    `$u='${psSingleQuote(baseUrl)}'`,
    `$token='${psSingleQuote(token || '')}'`,
    `$installerName='${psSingleQuote(artifact.name)}'`,
    '$headers=@{}; if($token){ $headers["X-AIBridge-Token"]=$token }',
    '$installerUrl = "$u/artifacts/" + [Uri]::EscapeDataString($installerName)',
    "$downloadDir=Join-Path $env:TEMP 'AIBridgeInstaller'",
    '$installer=Join-Path $downloadDir $installerName',
    'New-Item -ItemType Directory -Force -Path $downloadDir | Out-Null',
    'Write-Host "正在下载构建产物：$installerUrl"',
    'Invoke-WebRequest -UseBasicParsing -Uri $installerUrl -Headers $headers -OutFile $installer',
    'Write-Host ("构建产物已下载：{0}（{1:n0} 字节）" -f $installer, (Get-Item $installer).Length)',
    'try { Unblock-File -Path $installer -ErrorAction SilentlyContinue } catch { }',
    "if($installerName -match '\\.msi$'){",
    "  Write-Host '正在静默安装 MSI……'",
    "  $proc=Start-Process msiexec.exe -ArgumentList @('/i', $installer, '/qn', '/norestart') -Wait -PassThru",
    '} else {',
    "  Write-Host '正在使用 /S 参数运行安装程序……'",
    "  $proc=Start-Process -FilePath $installer -ArgumentList @('/S') -Wait -PassThru",
    '}',
    'if($proc.ExitCode -ne 0){ throw "Installer exited with code $($proc.ExitCode)" }',
    "Write-Host '构建产物安装成功。'",
  ].join('\n')
}

export function buildJob(kind, params = {}, ctx = {}) {
  const baseUrl = ctx.baseUrl || ''
  const token = ctx.token || ''
  const jobId = ctx.jobId || 'job'
  if (kind === 'powershell') {
    const script = String(params.script || '').trim()
    if (!script) throw new Error('缺少 PowerShell 脚本')
    return {
      title: String(params.title || '自定义 PowerShell').trim().slice(0, 80) || '自定义 PowerShell',
      script,
      timeoutMs: params.timeoutMs,
    }
  }
  if (kind === 'screenshot') {
    return { title: '截取屏幕', script: screenshotScript({ jobId, baseUrl, token }), timeoutMs: 5 * 60 * 1000 }
  }
  if (kind === 'preflight') {
    return { title: '环境预检', script: preflightScript(), timeoutMs: 5 * 60 * 1000 }
  }
  if (kind === 'test') {
    return { title: '测试 Agent', script: testScript(), timeoutMs: 2 * 60 * 1000 }
  }
  if (kind === 'fetch-artifact') {
    const remotePath = String(params.path || '').trim()
    if (!remotePath) throw new Error('缺少远端路径')
    return {
      title: `取回产物 ${remotePath.split(/[\\/]/).pop()}`,
      script: fetchArtifactScript({ remotePath, baseUrl, token }),
      timeoutMs: 2 * 60 * 60 * 1000,
    }
  }
  if (kind === 'put-artifact') {
    const artifactName = String(params.artifactName || '').trim()
    const remotePath = String(params.remotePath || '').trim()
    if (!artifactName || !remotePath) throw new Error('缺少 artifactName 或 remotePath')
    return {
      title: `下发文件 ${artifactName}`,
      script: putArtifactScript({ artifactName, remotePath, sha256: params.sha256, baseUrl, token }),
      timeoutMs: 2 * 60 * 60 * 1000,
    }
  }
  if (kind === 'install-env') {
    return { title: '安装 Windows 构建环境', script: installEnvScript({ baseUrl, token }), timeoutMs: 2 * 60 * 60 * 1000 }
  }
  if (kind === 'install-artifact') {
    return {
      title: '安装最新构建产物',
      script: installArtifactScript({ baseUrl, token, artifact: ctx.artifact }),
      timeoutMs: 30 * 60 * 1000,
    }
  }
  throw new Error(`Windows 不支持任务类型：${kind}`)
}
