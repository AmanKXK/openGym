// The Coach on the personal PWA: AI-only (no canned demo provider).
// With a Kimi key it runs the real Kimi pipeline (lib/coach-kimi.js) and exposes the resulting
// proposal through the same job machine the UI already polls. Without a key it refuses up front
// with a clear "set your Kimi API key" message — it never fabricates a plan.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  key: '',
  run: vi.fn(),
  disclosure: vi.fn(() => ({ provider: 'kimi', providerLabel: 'Kimi', categories: ['plan', 'training', 'bodyweight', 'profile', 'prefs'], version: 1 })),
}))
vi.mock('./ai.js', async importOriginal => {
  const real = await importOriginal()
  return { ...real, hasAIKey: () => !!mocks.key }
})
vi.mock('./coach-kimi.js', () => ({
  kimiRun: (...a) => mocks.run(...a),
  kimiDisclosure: () => mocks.disclosure(),
}))

const {
  demoStatus, demoPlan, demoReview, demoRefine, demoDebrief, demoAsk, demoResolve, demoDisclosure,
} = await import('./coach-demo.js')

const S = {
  unit: 'kg', lang: 'zh', customEx: [], bodyweight: [], workouts: [], routines: [], week: {},
  coach: { profile: null, log: [], snapshots: [], chat: [], timings: [] },
}

beforeEach(() => {
  mocks.key = ''
  mocks.run.mockReset()
  // Drain any proposal left over from the previous test so the job machine starts idle.
  demoResolve()
})

describe('the AI-only Coach on the personal PWA', () => {
  it('reports Kimi as the provider in the disclosure', () => {
    expect(demoDisclosure()).toMatchObject({ provider: 'kimi', providerLabel: 'Kimi' })
  })

  it.each([
    ['review', () => demoReview(S, '')],
    ['plan', () => demoPlan(S, null)],
    ['refine', () => demoRefine(S, 'more legs')],
    ['debrief', () => demoDebrief(S, 'w1')],
    ['ask', () => demoAsk(S, 'how long should I rest?')],
  ])('refuses %s with an actionable message when no Kimi key is set', (_name, call) => {
    let err = null
    try { call() } catch (e) { err = e }
    expect(err).toBeTruthy()
    expect(err.message).toMatch(/Kimi API key/i)
    expect(err.code).toBe('nokey')
    expect(demoStatus().job).toBe(null)
    expect(mocks.run).not.toHaveBeenCalled()
  })

  it('starts a real Kimi job when a key is set, and exposes its validated proposal', async () => {
    mocks.key = 'sk-test'
    const proposal = { id: 'kimi-1', kind: 'create', createdAt: Date.now(), expiresAt: Date.now() + 864e5, planHash: 'h', iteration: 1, bundle: { week: {} } }
    mocks.run.mockResolvedValue(proposal)
    const { job } = demoPlan(S, null)
    expect(job?.id).toMatch(/^kimi-/)
    expect(demoStatus().job).toBe(job)
    await Promise.resolve(); await Promise.resolve()
    expect(demoStatus().pending).toEqual(proposal)
    expect(demoStatus().job).toBe(null)
    expect(mocks.run).toHaveBeenCalledTimes(1)
    expect(demoResolve()).toEqual({ ok: true })
    expect(demoStatus().pending).toBe(null)
  })

  it('records a friendly failure and frees the job machine when Kimi errors (e.g. 429)', async () => {
    mocks.key = 'sk-test'
    mocks.run.mockRejectedValue(Object.assign(new Error('API_429: rate limit'), { errorClass: 'quota' }))
    const { job } = demoReview(S, '')
    expect(job?.id).toMatch(/^kimi-/)
    await Promise.resolve(); await Promise.resolve()
    expect(demoStatus().job).toBe(null)
    expect(demoStatus().lastError?.errorClass).toBe('quota')
    expect(demoStatus().lastError?.detail).toMatch(/Kimi|每分钟限/)
  })
})
