import { randomBytes } from 'node:crypto'
import { decodeText } from './state.mjs'

export const FINISHED_JOB_STATUSES = new Set(['success', 'failed', 'cancelled', 'timeout'])

export function newJobId() {
  return `job_${Date.now()}_${randomBytes(4).toString('hex')}`
}

export function normalizeTimeoutMs(value, fallback = 30 * 60 * 1000) {
  const ms = Number(value)
  if (!Number.isFinite(ms) || ms < 1000) return fallback
  return Math.min(Math.round(ms), 24 * 60 * 60 * 1000)
}

export function findJob(state, jobId) {
  const job = state.jobs.find((candidate) => candidate.id === jobId)
  if (!job) throw new Error(`未知任务：${jobId}`)
  return job
}

export function enqueueJob(state, agent, { id, kind, title, script, timeoutMs }) {
  const jobId = id || newJobId()
  const now = new Date().toISOString()
  const finalTimeoutMs = normalizeTimeoutMs(timeoutMs)
  const job = {
    id: jobId,
    agentId: agent.id,
    kind,
    title: String(title || '未命名任务').slice(0, 120),
    command: `[agent] ${String(title || '未命名任务').slice(0, 120)}`,
    status: 'queued',
    exitCode: null,
    cancelRequested: false,
    log: '',
    createdAt: now,
    startedAt: now,
    finishedAt: null,
    timeoutMs: finalTimeoutMs,
  }
  state.jobs.unshift(job)
  state.jobs = state.jobs.slice(0, 200)
  if (!Array.isArray(agent.queue)) agent.queue = []
  agent.queue.push({ id: jobId, kind, title: job.title, script, timeoutMs: finalTimeoutMs })
  return job
}

export function setJobProgress(state, payload) {
  const job = state.jobs.find((candidate) => candidate.id === payload.commandId || candidate.id === payload.id)
  if (!job) return null
  job.agentId = job.agentId || payload.agentId || null
  if (FINISHED_JOB_STATUSES.has(job.status)) return job
  job.status = job.cancelRequested ? 'cancelling' : 'running'
  const log = decodeText(payload, 'log')
  if (log.length > 0) job.log = log
  if (job.log.length > 200000) job.log = job.log.slice(-200000)
  return job
}

export function setJobResult(state, payload) {
  const job = state.jobs.find((candidate) => candidate.id === payload.commandId || candidate.id === payload.id)
  if (!job) return null
  job.agentId = job.agentId || payload.agentId || null
  const parsedExitCode = Number(payload.exitCode)
  const exitCode = Number.isFinite(parsedExitCode) ? parsedExitCode : 1
  if (job.cancelRequested || exitCode === 130) job.status = 'cancelled'
  else if (exitCode === 0) job.status = 'success'
  else if (exitCode === 124) job.status = 'timeout'
  else job.status = 'failed'
  job.exitCode = exitCode
  job.finishedAt = new Date().toISOString()
  job.log = decodeText(payload, 'log').slice(-200000)
  return job
}

export function cancelJob(state, jobId) {
  const job = findJob(state, jobId)
  for (const agent of state.agents) {
    if (!Array.isArray(agent.queue)) continue
    agent.queue = agent.queue.filter((command) => command.id !== jobId)
  }
  job.cancelRequested = true
  if (job.status === 'queued') {
    job.status = 'cancelled'
    job.exitCode = 130
    job.finishedAt = new Date().toISOString()
  } else if (job.status === 'running') {
    job.status = 'cancelling'
  }
  return job
}
