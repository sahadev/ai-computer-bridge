import { singleQuotedBody, shellQuote, withTokenQuery } from '../escape.mjs'

export const platform = 'linux'
export const label = 'Linux'
export const capabilities = ['shell', 'preflight', 'test', 'fetch-artifact', 'put-artifact']
export const defaultLabels = ['lan', 'linux']

export function buildAgentScript({ baseUrl, token }) {
  return `#!/bin/bash
set -u
BASE_URL='${singleQuotedBody(baseUrl)}'
TOKEN='${singleQuotedBody(token || '')}'
STATE_DIR="\${AIBRIDGE_AGENT_STATE_DIR:-\$HOME/.local/state/aibridge-agent}"
mkdir -p "\$STATE_DIR"
if [ -s "\$STATE_DIR/agent-id" ]; then AGENT_ID=\$(cat "\$STATE_DIR/agent-id"); else AGENT_ID="\$(hostname)-\$(whoami)-\$(date +%s)"; printf '%s\\n' "\$AGENT_ID" > "\$STATE_DIR/agent-id"; fi
auth_args=(-H "X-AIBridge-Token: \$TOKEN")
post_json() { printf '%s' "\$2" | curl --silent --show-error --connect-timeout 10 --max-time 30 --request POST "\${auth_args[@]}" --header 'Content-Type: application/json' --data-binary @- "\$BASE_URL\$1" 2>/dev/null; }
b64() { printf '%s' "\$1" | base64 | tr -d '\\r\\n'; }
b64dec() { printf '%s' "\$1" | base64 -d 2>/dev/null; }
register_agent() {
  local body="{\\"agentId\\":\\"\$AGENT_ID\\",\\"platform\\":\\"linux\\",\\"platformLabel\\":\\"Linux\\""
  body="\$body,\\"usernameBase64\\":\\"\$(b64 "\$(id -un)")\\""
  body="\$body,\\"computerNameBase64\\":\\"\$(b64 "\$(hostname)")\\""
  body="\$body,\\"osVersionBase64\\":\\"\$(b64 "\$(uname -r)")\\""
  body="\$body,\\"archBase64\\":\\"\$(b64 "\$(uname -m)")\\""
  body="\$body,\\"capabilities\\":[\\"shell\\",\\"preflight\\",\\"test\\",\\"fetch-artifact\\",\\"put-artifact\\"]"
  body="\$body,\\"labels\\":[\\"lan\\",\\"linux\\"]"
  body="\$body,\\"baseUrl\\":\\"\$BASE_URL\\",\\"startedAt\\":\\"\$(date -u '+%Y-%m-%dT%H:%M:%SZ')}\\"}"
  curl --fail --silent --show-error --connect-timeout 10 --max-time 30 --request POST "\${auth_args[@]}" --header 'Content-Type: application/json' --data-binary "\$body" "\$BASE_URL/api/agent/register" >/dev/null 2>&1
}
while true; do if register_agent; then break; fi; sleep 2; done
while true; do
  response=\$(curl --fail --silent --show-error --connect-timeout 10 --max-time 35 "\${auth_args[@]}" "\$BASE_URL/api/agent/next?agentId=\$AGENT_ID&format=shell" 2>/dev/null) || { sleep 2; continue; }
  [ -z "\$response" ] && { sleep 2; continue; }
  job_id=''; job_title=''; job_timeout=1800000; job_script_b64=''
  while IFS= read -r line; do
    [ -z "\$line" ] && continue
    key="\${line%%=*}"; value="\${line#*=}"
    case "\$key" in JOB_ID) job_id="\$value";; JOB_TITLE_B64) job_title="\$(b64dec "\$value")";; JOB_TIMEOUT_MS) job_timeout="\$value";; JOB_SCRIPT_B64) job_script_b64="\$value";; esac
  done <<< "\$response"
  [ -z "\$job_id" ] && continue
  script_path="/tmp/aibridge-job-\$job_id.sh"
  b64dec "\$job_script_b64" > "\$script_path"
  exit_code=0
  timeout_s=\$(( job_timeout / 1000 )); [ "\$timeout_s" -lt 1 ] && timeout_s=600
  set +e
  timeout "\$timeout_s" /bin/bash -lc "bash '\$script_path'" & child=\$!
  wait "\$child"; exit_code=\$?
  post_json "/api/agent/result" "{\\"agentId\\":\\"\$AGENT_ID\\",\\"commandId\\":\\"\$job_id\\",\\"exitCode\\":\$exit_code,\\"logBase64\\":\\"\$(b64 "任务已结束")\\"}" >/dev/null
  rm -f "\$script_path"
done
`
}

export function buildInstallScript() {
  return null
}

export function buildAgentCommand({ baseUrl, token }) {
  const url = withTokenQuery(`${baseUrl}/run_agent.sh`, token)
  return `curl -fsSL ${shellQuote(url)} | /bin/bash`
}

export function buildJob(kind, params = {}, ctx = {}) {
  const baseUrl = ctx.baseUrl || ''
  const token = ctx.token || ''
  const jobId = ctx.jobId || 'job'
  if (kind === 'shell') {
    const script = String(params.script || '').trim()
    if (!script) throw new Error('缺少 shell 脚本')
    return {
      title: String(params.title || '自定义 shell').trim().slice(0, 80) || '自定义 shell',
      script,
      timeoutMs: params.timeoutMs,
    }
  }
  if (kind === 'preflight') {
    return {
      title: '环境预检',
      script: 'uname -a; whoami; pwd; command -v git curl ssh python3 node npm docker || true; df -h "$HOME" | tail -1',
      timeoutMs: 5 * 60 * 1000,
    }
  }
  if (kind === 'test') {
    return { title: '测试 Agent', script: 'hostname; whoami; pwd; uname -a', timeoutMs: 2 * 60 * 1000 }
  }
  if (kind === 'fetch-artifact') {
    const remotePath = String(params.path || '').trim()
    if (!remotePath) throw new Error('缺少远端路径')
    const tokenSuffix = token ? `&token=${encodeURIComponent(token)}` : ''
    const uploadPrefix = `${baseUrl}/api/agent/artifact-upload?filename=`
    return {
      title: `取回产物 ${remotePath.split('/').pop()}`,
      script: [
        'set -e',
        `src=${shellQuote(remotePath)}`,
        '[ -f "$src" ] || { echo "找不到文件：$src" >&2; exit 1; }',
        'name=$(basename "$src" | sed "s/[^A-Za-z0-9._-]/_/g")',
        '[ -n "$name" ] || name=artifact.bin',
        `curl --fail --silent --show-error --request POST --connect-timeout 30 --max-time 3600 --header 'Content-Type: application/octet-stream' --data-binary "@$src" ${shellQuote(uploadPrefix)}"$name"${shellQuote(tokenSuffix)}`,
      ].join('\n'),
      timeoutMs: 2 * 60 * 60 * 1000,
    }
  }
  if (kind === 'put-artifact') {
    const artifactName = String(params.artifactName || '').trim()
    const remotePath = String(params.remotePath || '').trim()
    if (!artifactName || !remotePath) throw new Error('缺少 artifactName 或 remotePath')
    const url = withTokenQuery(`${baseUrl}/artifacts/${encodeURIComponent(artifactName)}`, token)
    return {
      title: `下发文件 ${artifactName}`,
      script: `set -e\nmkdir -p "$(dirname ${shellQuote(remotePath)})"\ncurl --fail --silent --show-error --location --output ${shellQuote(remotePath)}.tmp.$$ ${shellQuote(url)}\nmv -f ${shellQuote(remotePath)}.tmp.$$ ${shellQuote(remotePath)}\necho "文件已写入：${remotePath}"`,
      timeoutMs: 2 * 60 * 60 * 1000,
    }
  }
  if (kind === 'screenshot') throw new Error('Linux 截图能力尚未实现')
  throw new Error(`Linux 不支持任务类型：${kind}`)
}
