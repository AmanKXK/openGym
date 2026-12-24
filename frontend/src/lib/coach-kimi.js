// The AI Coach on the personal PWA, driven by the one shared Kimi key (lib/ai.js).
//
// Rather than a second opinion, this runs the exact same core the server and the phone's BYOK
// coach use (api/coach/core: payload allowlist, prompt, provider, parser, validator, one repair
// round) with Kimi's OpenAI-compatible endpoint as the provider. The result is a validated
// proposal in the same shape `coach-demo.js` returns, so every downstream surface — approval,
// snapshot/revert, the chat, the log — works unchanged.
//
// Nothing leaves the browser except to the Kimi endpoint the user configured in Settings → Kimi AI.
import { loadAI, hasAIKey } from './ai.js'
import { getLang, t } from './i18n.js'
import { planHash } from './coach.js'
import { HTTP_PROVIDERS, baseUrlFor } from '../../../api/coach/core/providers.js'
import compatible from '../../../api/coach/core/adapters/compatible.js'
import { build as buildPayload } from '../../../api/coach/core/payload.js'
import { runPipeline } from '../../../api/coach/core/pipeline.js'
import { waitingProposal } from '../../../api/coach/core/pending.js'

const PENDING_DAYS = 14
const HANDLE_KEY = 'gym_coach_handle'

function handle() {
  try {
    let h = localStorage.getItem(HANDLE_KEY)
    if (!h) {
      const bytes = new Uint8Array(12)
      if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(bytes)
      else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256) })
      h = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(0, 16)
      localStorage.setItem(HANDLE_KEY, h)
    }
    return h
  } catch { return 'pwa-coach' }
}

/**
 * Run one coach job against Kimi. Returns a validated `pending` proposal, or throws a readable
 * Error (with `errorClass` / `detail`) on provider or validator failure.
 * `opts` mirrors the payload builder: intake, note, refine, previous, workoutId, today, focus, vitals, routines.
 */
export async function kimiRun(S, kind, opts = {}) {
  const ai = loadAI()
  if (!ai.apiKey) throw Object.assign(new Error('NO_KEY'), { errorClass: 'auth' })

  const provider = 'compatible'
  const cfg = { provider, providerOptions: { [provider]: { baseUrl: baseUrlFor(provider, { providerOptions: { [provider]: { baseUrl: ai.baseUrl } } }) || ai.baseUrl } } }
  const env = { [HTTP_PROVIDERS[provider].apiKeyEnv]: ai.apiKey }
  const payload = buildPayload(S, {
    handle: handle(), kind,
    intake: opts.intake, note: opts.note, refine: opts.refine, previous: opts.previous,
    iteration: opts.iteration, workoutId: opts.workoutId, today: opts.today,
    focus: opts.focus, vitals: opts.vitals || null, routines: opts.routines || null,
    lang: getLang(),
  })

  const attempt = await runPipeline({
    adapter: compatible, cfg, kind, payload, model: ai.model, timeoutMs: 90000,
    invokeOpts: { env, fetch: globalThis.fetch, maxTokens: 16000 },
  })
  if (!attempt.ok) {
    const detail = attempt.detail || (Array.isArray(attempt.errors) ? attempt.errors.slice(0, 3).map(String).join(' · ').slice(0, 300) : null)
    throw Object.assign(new Error(t('Kimi could not finish this request.') + (detail ? ' ' + detail : '')), {
      errorClass: attempt.errorClass || 'unusable', detail,
    })
  }
  if (attempt.nochange) {
    throw Object.assign(new Error(attempt.reading || t('Nothing to change right now.')), { errorClass: 'nochange', nochange: true })
  }
  const as = attempt.kind || kind
  const base = {
    id: 'kimi-' + Date.now().toString(36), kind: as,
    createdAt: Date.now(), expiresAt: Date.now() + PENDING_DAYS * 86400000,
    planHash: planHash(S), iteration: opts.iteration || 1,
    ...(kind === 'debrief' ? { workout: opts.workoutMeta || null } : {}),
    ...(as === 'ask' || as === 'adapt' ? { prev: waitingProposal(opts.prevPending || null) } : {}),
    ...(as !== kind ? { from: kind } : {}),
    ...(kind === 'adapt' ? { activeId: opts.activeId || null, focus: payload.focus } : {}),
  }
  return { ...base, ...attempt.result }
}

export const kimiDisclosure = () => ({
  provider: 'kimi', providerLabel: 'Kimi',
  categories: ['plan', 'training', 'bodyweight', 'profile', 'prefs'], version: 1,
})
