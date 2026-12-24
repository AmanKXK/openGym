// One global AI configuration for the whole PWA: a single Kimi API key entered once in
// Settings → Kimi AI, shared by every AI feature (photo meal logging, the Coach, and the
// training report analysis). Stored only in this browser's localStorage — never in the repo,
// never on a server, never inside the synced profile state (`gym_state_v1`).
//
// Kimi's OpenAI-compatible Chat Completions endpoint is used throughout:
//   https://api.moonshot.cn/v1/chat/completions
// The default model `kimi-k3.1-pro` is Kimi's current flagship with native vision.
import { todayISO } from './format.ts'

export const AI_KEY = 'gym_ai_v1'
export const DEFAULT_AI = {
  apiKey: '',
  model: 'kimi-k3.1-pro',
  baseUrl: 'https://api.moonshot.cn/v1',
}

const empty = () => ({ ...DEFAULT_AI })

export function loadAI() {
  try {
    const raw = localStorage.getItem(AI_KEY)
    if (!raw) return empty()
    const p = JSON.parse(raw)
    return {
      apiKey: typeof p.apiKey === 'string' ? p.apiKey : '',
      model: typeof p.model === 'string' && p.model.trim() ? p.model.trim() : DEFAULT_AI.model,
      baseUrl: typeof p.baseUrl === 'string' && p.baseUrl.trim() ? p.baseUrl.trim().replace(/\/+$/, '') : DEFAULT_AI.baseUrl,
    }
  } catch { return empty() }
}

export function saveAI(patch) {
  const cur = loadAI()
  const next = {
    apiKey: patch && patch.apiKey !== undefined ? String(patch.apiKey).trim() : cur.apiKey,
    model: patch && patch.model !== undefined ? (String(patch.model).trim() || DEFAULT_AI.model) : cur.model,
    baseUrl: patch && patch.baseUrl !== undefined ? (String(patch.baseUrl).trim().replace(/\/+$/, '') || DEFAULT_AI.baseUrl) : cur.baseUrl,
  }
  try { localStorage.setItem(AI_KEY, JSON.stringify(next)) } catch { /* quota / private mode */ }
  return next
}

export const hasAIKey = () => !!loadAI().apiKey

const sleep = ms => new Promise(r => setTimeout(r, ms))

/**
 * Call Kimi's OpenAI-compatible endpoint. `messages` is the full message array (may include
 * image_url parts for vision). A 429 (rate limit, e.g. Tier0's 3 RPM) is retried with exponential
 * backoff (1s / 2s / 4s) so a brief burst does not fail a whole request.
 * Throws a readable Error on failure: NO_KEY | NETWORK | EMPTY | BAD_JSON | API_<status>: <detail>
 */
export async function callKimi(messages, opts = {}) {
  const ai = loadAI()
  const apiKey = (opts.apiKey || ai.apiKey || '').trim()
  if (!apiKey) throw new Error('NO_KEY')
  const baseUrl = (opts.baseUrl || ai.baseUrl || DEFAULT_AI.baseUrl).replace(/\/+$/, '')
  const model = (opts.model || ai.model || DEFAULT_AI.model).trim() || DEFAULT_AI.model
  const body = {
    model,
    messages,
    ...(opts.json === false ? {} : { response_format: { type: 'json_object' } }),
    ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
  }
  const retries = opts.retry === false ? 0 : (opts.maxRetries ?? 3)
  let lastErr = null
  for (let attempt = 0; attempt <= retries; attempt++) {
    let res
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
        signal: opts.signal,
      })
    } catch (e) {
      if (e?.name === 'AbortError') throw e
      throw new Error('NETWORK')
    }
    if (res.status === 429 && attempt < retries) {
      let wait = Math.min(8000, 1000 * Math.pow(2, attempt))
      try {
        const retryAfter = Number(res.headers?.get?.('Retry-After'))
        if (Number.isFinite(retryAfter) && retryAfter > 0) wait = Math.min(15000, Math.max(wait, retryAfter * 1000))
      } catch { /* ignore */ }
      lastErr = 'API_429'
      await sleep(wait)
      continue
    }
    if (!res.ok) {
      let detail = ''
      try { const j = await res.json(); detail = j?.error?.message || j?.message || '' } catch { /* ignore */ }
      throw new Error('API_' + res.status + (detail ? ': ' + detail : ''))
    }
    const data = await res.json().catch(() => null)
    const text = data?.choices?.[0]?.message?.content
    if (!text) throw new Error('EMPTY')
    return text
  }
  throw new Error(lastErr || 'API_429')
}

/** Translate an error from callKimi into a concise, actionable Chinese message. */
export function friendlyAIError(m, fallback = '无法完成此次 AI 请求。') {
  const s = String(m || '')
  if (s === 'NO_KEY') return '请先在「设置 → Kimi AI」填写 API 密钥并保存。'
  if (s === 'NETWORK') return '无法连接 Kimi，请检查网络与 API 地址后重试。'
  if (s === 'EMPTY' || s === 'BAD_JSON') return 'Kimi 返回了无法解析的结果，请重试。'
  if (s.startsWith('API_429') || s.includes('rate limit')) {
    return 'Kimi 请求过于频繁（免费账户每分钟限 3 次、并发 1），请等待约 1 分钟再试；在 platform.moonshot.cn 累计充值 ¥50 可升至每分钟 100 次。'
  }
  if (s.startsWith('API_401')) return 'Kimi 密钥无效，请在「设置 → Kimi AI」核对后重新保存。'
  if (s.startsWith('API_404')) return '模型不存在或无权限，请检查「设置 → Kimi AI」中的模型名称。'
  if (s.startsWith('API_')) return 'Kimi 错误：' + s.slice(4)
  return fallback
}

/** Call Kimi and parse a strict JSON object out of the answer (strips code fences). */
export async function callKimiJSON(system, user, opts = {}) {
  const text = await callKimi([
    { role: 'system', content: system },
    { role: 'user', content: typeof user === 'string' ? user : JSON.stringify(user) },
  ], opts)
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim())
  } catch { throw new Error('BAD_JSON') }
}

export { todayISO }
