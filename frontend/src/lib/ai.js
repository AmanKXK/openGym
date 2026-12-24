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

/**
 * Call Kimi's OpenAI-compatible endpoint. `messages` is the full message array (may include
 * image_url parts for vision). Throws a readable Error on failure:
 *   NO_KEY | NETWORK | EMPTY | BAD_JSON | API_<status>: <detail>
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
