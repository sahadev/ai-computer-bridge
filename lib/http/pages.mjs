import { htmlEscape } from '../escape.mjs'

export function renderPairingCodePage({ productName, urls, action, errorMessage = '' }) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${htmlEscape(productName)}</title>
  <style>
    :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #10141c; color: #edf3ff; }
    main { width: min(520px, calc(100vw - 40px)); border: 1px solid #344154; border-radius: 8px; padding: 28px; background: #171d27; }
    h1 { margin: 0 0 10px; font-size: 28px; }
    p { color: #aeb9c9; line-height: 1.55; }
    label { display: block; margin: 22px 0 8px; color: #dce7f8; font-weight: 700; }
    input { width: 100%; box-sizing: border-box; min-height: 58px; border: 1px solid #52637a; border-radius: 6px; padding: 10px 14px; background: #0b0f16; color: #edf3ff; font: 32px ui-monospace, SFMono-Regular, Consolas, monospace; }
    button { width: 100%; min-height: 48px; margin-top: 12px; border: 0; border-radius: 6px; background: #8ee6c8; color: #07110e; font: 700 16px ui-sans-serif, system-ui, sans-serif; cursor: pointer; }
    .error { color: #ffb6ae; }
    .addresses { margin-top: 22px; font-size: 13px; overflow-wrap: anywhere; }
  </style>
</head>
<body>
  <main>
    <h1>${htmlEscape(productName)}</h1>
    <p>请输入控制电脑上显示的 6 位配对码。</p>
    ${errorMessage ? `<p class="error" role="alert">${htmlEscape(errorMessage)}</p>` : ''}
    <form method="get" action="${htmlEscape(action)}">
      <label for="code">配对码</label>
      <input id="code" name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" autofocus required />
      <button type="submit">连接</button>
    </form>
    <p class="addresses">可见的局域网地址：${htmlEscape(urls.join(', ') || '无')}</p>
  </main>
</body>
</html>`
}

export function renderPairingPage({
  productName,
  base,
  pairingCode,
  tunnelTarget,
  port,
  commands,
  htmlEscape: escapeHtml = htmlEscape,
}) {
  const macUninstall =
    '/bin/launchctl bootout gui/$(id -u)/com.aibridge.agent 2>/dev/null; rm -rf "$HOME/Library/LaunchAgents/com.aibridge.agent.plist" "$HOME/Library/Application Support/AI Computer Bridge" "$HOME/Applications/AI Computer Bridge Agent.app"'
  const tunnelDetails = tunnelTarget
    ? `<p>当前通过 SSH 反向隧道连接到控制面目标 <code>${escapeHtml(tunnelTarget)}</code>。远端浏览器的 <code>127.0.0.1:${port}</code> 已转发到控制电脑上的 ${escapeHtml(productName)}。</p>`
    : `<p>远端电脑不在同一局域网时，在控制电脑上执行：</p>
      <pre>aibridge start --tunnel user@remote-host
# 或使用已启动的控制面：
aibridge tunnel user@remote-host
# 等价于：
ssh -N -R 127.0.0.1:${port}:127.0.0.1:${port} user@remote-host</pre>
      <p>保持 SSH 连接打开，然后在远端浏览器打开 <code>http://127.0.0.1:${port}/?code=${escapeHtml(pairingCode || '')}</code>。</p>`
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(productName)}</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f5f7fb; --surface: #ffffff; --surface-2: #edf2f8; --text: #151922; --muted: #5f6b7a;
      --line: #d7dee9; --primary: #1769e0; --primary-text: #ffffff;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--text); }
    main { max-width: 980px; margin: 0 auto; padding: 28px 20px 56px; }
    section, details { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 18px; margin-top: 16px; }
    h1 { margin: 0 0 10px; font-size: clamp(30px, 6vw, 52px); line-height: 0.98; }
    h2 { margin: 0 0 12px; font-size: 20px; }
    p { line-height: 1.55; }
    a { color: #1769e0; }
    code, pre, textarea { font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; background: #10141c; color: #edf3ff; border-radius: 8px; padding: 14px; }
    button { border: 1px solid #b7c1d1; background: var(--surface); color: var(--text); border-radius: 6px; padding: 9px 12px; cursor: pointer; margin: 0 8px 8px 0; font: inherit; }
    button.primary { border-color: var(--primary); background: var(--primary); color: var(--primary-text); font-weight: 800; }
    button.copy-main { min-height: 52px; padding: 0 20px; font-size: 16px; }
    summary { cursor: pointer; font-weight: 800; }
    .muted { color: var(--muted); }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtml(productName)}</h1>
    <p>把一台电脑接入控制面。远端不需要安装 AI 运行时，只需要在终端或 PowerShell 里运行下面的命令。</p>
    <p class="muted">当前控制面地址：<code>${escapeHtml(base)}</code> · <a href="/console">打开控制台</a></p>

    <section>
      <h2>1. macOS 临时运行 Agent（前台）</h2>
      <p>在远端 Mac 的终端里运行。保持终端窗口打开，控制面即可操作这台 Mac。</p>
      <pre id="macTempCommand">${escapeHtml(commands.macTemp)}</pre>
      <button class="primary copy-main" onclick="copyText('macTempCommand', this)">复制 macOS 临时 Agent 命令</button>
    </section>

    <section>
      <h2>2. macOS 安装为 LaunchAgent（推荐，常驻 GUI 会话）</h2>
      <p>安装后 Agent 会在当前用户的 Aqua 图形会话里运行并开机自启，适合截图、AppleScript 和 GUI 自动化。</p>
      <pre id="macInstallCommand">${escapeHtml(commands.macInstall)}</pre>
      <button class="primary copy-main" onclick="copyText('macInstallCommand', this)">复制 macOS 安装命令</button>
      <p class="muted">卸载：<code>${escapeHtml(macUninstall)}</code></p>
    </section>

    <section>
      <h2>3. Windows 临时运行 Agent（PowerShell）</h2>
      <p>在 Windows PowerShell 里运行。保持窗口打开，控制面即可操作这台 Windows。</p>
      <pre id="winAgentCommand">${escapeHtml(commands.winAgent)}</pre>
      <button class="primary copy-main" onclick="copyText('winAgentCommand', this)">复制 Windows Agent 命令</button>
      <details style="margin-top:12px">
        <summary>可选：安装 Windows 构建环境</summary>
        <pre id="winInstallEnvCommand">${escapeHtml(commands.winInstallEnv)}</pre>
        <button onclick="copyText('winInstallEnvCommand', this)">复制构建环境命令</button>
      </details>
    </section>

    <details ${tunnelTarget ? 'open' : ''}>
      <summary>远端不在同一局域网？用 SSH 反向隧道</summary>
      ${tunnelDetails}
    </details>

    <details>
      <summary>权限提示</summary>
      <p>第一次截图或做 GUI 自动化时，macOS 会在远端桌面弹出屏幕录制、辅助功能或自动化的授权提示，请在远端桌面点允许；如果没有弹出，去「系统设置 → 隐私与安全性」里手动授权。Windows 截图/安装软件可能需要交互桌面或管理员权限。</p>
    </details>
  </main>
  <script>
    async function copyText(id, button) {
      const text = document.getElementById(id).textContent;
      let copied = false;
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch (error) {
        const area = document.createElement('textarea');
        area.value = text;
        document.body.appendChild(area);
        area.select();
        copied = document.execCommand('copy');
        area.remove();
      }
      const original = button.textContent;
      button.textContent = copied ? '已复制' : '复制失败，请手动选择文本';
      setTimeout(() => { button.textContent = original; }, 1600);
    }
  </script>
</body>
</html>`
}

export function renderConsolePage({ productName, pairingCode, tunnelTarget }) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${htmlEscape(productName)} 控制台</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #0f1318; --surface: #171d25; --surface-2: #202836; --text: #edf3f7; --muted: #9aa8b6;
      --line: #303a48; --primary: #8ee6c8; --primary-text: #07110e;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--text); }
    main { max-width: 1380px; margin: 0 auto; padding: 28px 20px 56px; }
    header { display: flex; align-items: end; justify-content: space-between; gap: 18px; margin-bottom: 18px; }
    h1 { margin: 0; font-size: clamp(32px, 5vw, 54px); line-height: 0.98; }
    h2 { margin: 0 0 12px; font-size: 19px; }
    p { line-height: 1.55; }
    a { color: var(--primary); }
    button, select { border: 1px solid var(--line); background: var(--surface-2); color: var(--text); border-radius: 6px; padding: 9px 12px; cursor: pointer; margin: 0 8px 8px 0; font: inherit; }
    button.primary { border-color: var(--primary); background: var(--primary); color: var(--primary-text); font-weight: 800; }
    textarea { width: 100%; min-height: 112px; border: 1px solid var(--line); border-radius: 8px; padding: 10px; background: #0c1015; color: var(--text); font: inherit; }
    code, pre, textarea { font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; background: #0c1015; color: #e8f2ee; border-radius: 8px; padding: 12px; }
    section { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 16px; min-width: 0; }
    .muted { color: var(--muted); }
    .console-grid { display: grid; grid-template-columns: minmax(340px, 0.9fr) minmax(0, 1.1fr); gap: 16px; align-items: start; }
    .stack { display: grid; gap: 16px; }
    .metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
    .metric { background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
    .metric strong { display: block; font-size: 26px; }
    .pairing-code { text-align: right; }
    .pairing-code strong { display: block; margin: 3px 0 5px; font: 700 28px ui-monospace, SFMono-Regular, Consolas, monospace; }
    .item { border: 1px solid var(--line); border-radius: 8px; padding: 12px; margin-top: 10px; background: rgba(255, 255, 255, 0.02); }
    .item p { margin-bottom: 0; }
    .badge { display: inline-block; border: 1px solid var(--line); border-radius: 999px; padding: 1px 8px; font-size: 12px; margin-right: 4px; }
    .log { max-height: 300px; overflow: auto; }
    .shots { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    img.shot { max-width: 100%; height: auto; border: 1px solid var(--line); border-radius: 6px; }
    .field { margin-bottom: 10px; }
    @media (max-width: 920px) {
      header, .console-grid, .metrics { grid-template-columns: 1fr; display: grid; }
      .pairing-code { text-align: left; }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <div>
        <p class="muted">AI Computer Bridge 控制台</p>
        <h1>操作已连接的 macOS / Windows。</h1>
        ${tunnelTarget ? `<p class="muted">SSH 反向隧道：${htmlEscape(tunnelTarget)}</p>` : ''}
      </div>
      <div class="pairing-code">
        <span class="muted">配对码</span>
        <strong>${htmlEscape(pairingCode || '无需配对')}</strong>
        <a href="/">打开配对页面</a>
      </div>
    </header>

    <div class="metrics">
      <div class="metric"><span class="muted">Agent</span><strong id="metricAgents">0</strong></div>
      <div class="metric"><span class="muted">任务</span><strong id="metricJobs">0</strong></div>
      <div class="metric"><span class="muted">截图</span><strong id="metricScreenshots">0</strong></div>
      <div class="metric"><span class="muted">产物</span><strong id="metricArtifacts">0</strong></div>
    </div>

    <div class="console-grid">
      <div class="stack">
        <section>
          <h2>已连接 Agent</h2>
          <div id="agents" class="muted">加载中……</div>
          <p style="margin-top:12px">
            <label for="agentSelect" class="muted">操作目标：</label>
            <select id="agentSelect"></select>
          </p>
          <p>
            <button onclick="refreshStatus()">刷新</button>
            <button onclick="testAgent()">测试 Agent</button>
            <button onclick="preflightAgent()">环境预检</button>
            <button class="primary" onclick="captureScreenshot()">截取屏幕</button>
            <button onclick="installEnv()">安装构建环境</button>
            <button onclick="installArtifact()">安装最新产物</button>
          </p>
        </section>

        <section>
          <h2>运行脚本</h2>
          <div class="field">
            <select id="scriptKind">
              <option value="shell">zsh / shell 脚本</option>
              <option value="applescript">AppleScript</option>
              <option value="powershell">PowerShell</option>
            </select>
          </div>
          <textarea id="customScript" placeholder="输入要在选中的 Agent 上运行的脚本"></textarea>
          <p><button class="primary" onclick="runScript()">运行</button></p>
        </section>
      </div>

      <div class="stack">
        <section>
          <h2>截图</h2>
          <div id="screenshots" class="muted">加载中……</div>
        </section>

        <section>
          <h2>任务</h2>
          <div id="jobs" class="muted">加载中……</div>
        </section>

        <section>
          <h2>产物</h2>
          <div id="artifacts" class="muted">加载中……</div>
        </section>

        <section>
          <h2>消息与日志</h2>
          <div id="messages" class="muted">加载中……</div>
          <div id="logs" class="muted">加载中……</div>
        </section>
      </div>
    </div>
  </main>
  <script>
    const jobStatusLabels = Object.freeze({
      queued: '排队中', running: '运行中', cancelling: '取消中', cancelled: '已取消',
      success: '成功', failed: '失败', timeout: '超时'
    });
    function jobStatusLabel(status) { return jobStatusLabels[String(status || '')] || String(status || ''); }
    let selectedAgentId = '';
    async function api(path, options = {}) {
      const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
      const response = await fetch(path, { ...options, headers });
      const text = await response.text();
      let payload;
      try { payload = JSON.parse(text); } catch { payload = text; }
      if (!response.ok) throw new Error(typeof payload === 'string' ? payload : payload.error || response.statusText);
      return payload;
    }
    function escapeHtml(value) {
      return String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    }
    function formatBytes(value) {
      const bytes = Number(value || 0);
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    }
    function selectedAgent(status) {
      return status.agents.find((agent) => agent.id === selectedAgentId) || status.agents[0] || null;
    }
    function updateScriptKinds(agent) {
      const select = document.getElementById('scriptKind');
      const current = select.value;
      const kinds = [];
      if (!agent || (agent.capabilities || []).includes('shell')) kinds.push(['shell', 'zsh / shell 脚本']);
      if (agent && (agent.capabilities || []).includes('powershell')) kinds.push(['powershell', 'PowerShell 脚本']);
      if (agent && (agent.capabilities || []).includes('applescript')) kinds.push(['applescript', 'AppleScript']);
      select.innerHTML = kinds.map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('');
      if (kinds.some(([value]) => value === current)) select.value = current;
    }
    function renderStatus(status) {
      document.getElementById('metricAgents').textContent = status.agents.length;
      document.getElementById('metricJobs').textContent = status.jobs.length;
      document.getElementById('metricScreenshots').textContent = status.screenshots.length;
      document.getElementById('metricArtifacts').textContent = status.artifacts.length;

      if (selectedAgentId && !status.agents.some((agent) => agent.id === selectedAgentId)) selectedAgentId = '';
      const agentSelect = document.getElementById('agentSelect');
      agentSelect.innerHTML = status.agents.map((agent) =>
        '<option value="' + escapeHtml(agent.id) + '">' +
        escapeHtml(agent.username || '') + '@' + escapeHtml(agent.computerName || agent.id) +
        ' · ' + escapeHtml(agent.platformLabel || agent.platform) + '</option>'
      ).join('');
      if (selectedAgentId) agentSelect.value = selectedAgentId;
      else if (status.agents.length) { selectedAgentId = status.agents[0].id; agentSelect.value = selectedAgentId; }
      updateScriptKinds(selectedAgent(status));

      const agents = document.getElementById('agents');
      if (!status.agents.length) {
        agents.textContent = '暂无已连接的 Agent。打开配对页面复制命令到远端运行。';
      } else {
        agents.innerHTML = status.agents.map((agent) => '<div class="item"><strong>' +
          escapeHtml(agent.username || '') + '@' + escapeHtml(agent.computerName || '') +
          '</strong> <span class="badge">' + escapeHtml(agent.platformLabel || agent.platform) + '</span>' +
          '<span class="badge">' + escapeHtml(agent.online ? (agent.status === 'busy' ? '忙碌' : '在线') : '离线') + '</span><br>ID: ' +
          escapeHtml(agent.id) + '<br>系统：' + escapeHtml(agent.osVersion || '未知') + ' / ' + escapeHtml(agent.arch || '未知') +
          '<br>能力：' + escapeHtml((agent.capabilities || []).join(', ')) +
          '<br>标签：' + escapeHtml((agent.labels || []).join(', ')) +
          '<br>最近在线：' + escapeHtml(agent.lastSeenAt || '') +
          '<br>排队任务：' + escapeHtml(agent.queueLength || 0) + '</div>').join('');
      }

      const screenshots = document.getElementById('screenshots');
      if (!status.screenshots.length) {
        screenshots.textContent = '暂无截图。';
      } else {
        screenshots.innerHTML = '<div class="shots">' + status.screenshots.slice(0, 8).map((shot) => '<div class="item"><strong>' +
          escapeHtml(shot.name) + '</strong><br><span class="muted">' + formatBytes(shot.size) + ' - ' + escapeHtml(shot.mtime) +
          '</span><p><a href="' + escapeHtml(shot.href) + '" target="_blank">打开</a></p><img class="shot" alt="截图" src="' +
          escapeHtml(shot.href) + '" /></div>').join('') + '</div>';
      }

      const jobs = document.getElementById('jobs');
      if (!status.jobs.length) {
        jobs.textContent = '暂无任务。';
      } else {
        jobs.innerHTML = status.jobs.map((job) => '<div class="item"><strong>' + escapeHtml(jobStatusLabel(job.status)) +
          '</strong> ' + escapeHtml(job.command || job.title) + '<br><span class="muted">' +
          escapeHtml(job.startedAt || '') + (job.finishedAt ? ' - ' + escapeHtml(job.finishedAt) : '') +
          (job.exitCode == null ? '' : '，退出码=' + escapeHtml(job.exitCode)) + '</span>' +
          (['queued', 'running', 'cancelling'].includes(job.status) ? '<p><button onclick="cancelJob(\\'' + escapeHtml(job.id) + '\\')">取消任务</button></p>' : '') +
          '<pre class="log">' + escapeHtml(job.log || '') + '</pre></div>').join('');
      }

      const artifacts = document.getElementById('artifacts');
      if (!status.artifacts.length) {
        artifacts.textContent = '暂无产物。用 CLI fetch/get 从远端取回，或 put 下发文件。';
      } else {
        artifacts.innerHTML = status.artifacts.map((artifact) => '<div class="item"><strong>' +
          escapeHtml(artifact.name) + '</strong><br><span class="muted">' + formatBytes(artifact.size) + ' - ' +
          escapeHtml(artifact.mtime) + '</span><p><a href="' + escapeHtml(artifact.href) + '" target="_blank">下载</a></p></div>').join('');
      }

      const messages = document.getElementById('messages');
      if (!status.messages.length) messages.textContent = '暂无消息。';
      else messages.innerHTML = status.messages.slice(0, 10).map((message) => '<div class="item"><strong>' +
        escapeHtml(message.direction) + '</strong> ' + escapeHtml(message.author || '') + '<br>' +
        escapeHtml(message.text) + '<br><span class="muted">' + escapeHtml(message.createdAt || '') + '</span></div>').join('');

      const logs = document.getElementById('logs');
      if (!status.logs.length) {
        logs.textContent = '暂无已上传日志。';
      } else {
        logs.innerHTML = status.logs.slice(0, 8).map((entry) => '<div class="item"><strong>' +
          escapeHtml(entry.source) + '</strong> 退出码=' + escapeHtml(entry.exitCode) + ' ' +
          escapeHtml(entry.username || '') + '@' + escapeHtml(entry.computerName || '') +
          '<br><span class="muted">' + escapeHtml(entry.receivedAt) + '</span><pre class="log">' +
          escapeHtml(entry.log || '') + '</pre></div>').join('');
      }
    }
    async function refreshStatus() {
      try {
        renderStatus(await api('/api/status'));
      } catch (error) {
        console.error(error);
      }
    }
    function currentAgentId() {
      const select = document.getElementById('agentSelect');
      return select.value || selectedAgentId || '';
    }
    async function postJob(path, body) {
      const agentId = currentAgentId();
      const result = await api(path, { method: 'POST', body: JSON.stringify({ agentId, ...body }) });
      alert('任务已加入队列：' + result.id);
      await refreshStatus();
    }
    async function testAgent() { await postJob('/api/agent/test', {}); }
    async function preflightAgent() { await postJob('/api/agent/preflight', {}); }
    async function captureScreenshot() { await postJob('/api/agent/capture-screenshot', {}); }
    async function installEnv() { await postJob('/api/agent/install-env', {}); }
    async function installArtifact() { await postJob('/api/agent/install-artifact', {}); }
    async function runScript() {
      const kind = document.getElementById('scriptKind').value;
      const textarea = document.getElementById('customScript');
      const script = textarea.value.trim();
      if (!script) { alert('请先输入脚本。'); return; }
      const agentId = currentAgentId();
      const result = await api('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({ agentId, kind, title: '控制台 ' + kind, script }),
      });
      alert('任务已加入队列：' + result.id);
      await refreshStatus();
    }
    async function cancelJob(jobId) {
      await api('/api/jobs/' + encodeURIComponent(jobId) + '/cancel', { method: 'POST', body: '{}' });
      await refreshStatus();
    }
    document.getElementById('agentSelect').addEventListener('change', async (event) => {
      selectedAgentId = event.target.value;
      const status = await api('/api/status');
      updateScriptKinds(selectedAgent(status));
    });
    refreshStatus();
    setInterval(refreshStatus, 3000);
  </script>
</body>
</html>`
}
