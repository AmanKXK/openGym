// Settings → Kimi AI: the one place to enter the shared Kimi API key for the whole PWA.
// Photo meal logging, the AI Coach, and the training-report analysis all read this config
// (lib/ai.js). The key is a plain, paste-friendly text field (not type="password": iOS Chinese
// input methods refuse to paste into password fields), with an optional hide/show toggle.
// The key stays in this browser's localStorage only — never in the repo or on a server.
import { useState } from 'react'
import { t } from '../lib/i18n.js'
import { loadAI, saveAI, DEFAULT_AI, callKimi } from '../lib/ai.js'
import { Section, Button } from './ui.jsx'
import './NutritionCard.css'

export default function KimiSettings() {
  const [cfg, setCfg] = useState(loadAI)
  // Plain visible text by default so iOS / Chinese input methods can paste freely.
  const [show, setShow] = useState(true)
  const [status, setStatus] = useState('') // '', 'testing', 'ok', 'error'
  const [msg, setMsg] = useState('')
  const field = (key, value) => setCfg(prev => ({ ...prev, [key]: value }))

  const save = () => {
    const next = saveAI(cfg)
    setCfg(next)
    setStatus('')
    setMsg(t('Saved. This key is now used by all AI features.'))
  }

  const test = async () => {
    setStatus('testing')
    setMsg('')
    try {
      await callKimi([{ role: 'user', content: 'ping' }], {
        apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, model: cfg.model, maxTokens: 8,
      })
      setStatus('ok')
      setMsg(t('Connected to Kimi successfully.'))
    } catch (e) {
      const m = e?.message || ''
      setStatus('error')
      setMsg(m === 'NO_KEY' ? t('Enter your API key first.')
        : m === 'NETWORK' ? t('Could not reach Kimi. Check your connection and API endpoint.')
          : m.startsWith('API_') ? t('Kimi error: {0}', m.slice(4))
            : t('Could not connect to Kimi.'))
    }
  }

  return <Section title={t('Kimi AI')}
    footer={t('Enter your Kimi API key once here. It is shared by photo meal logging, the AI Coach and the training report analysis. The key stays in this browser only. Get one at platform.moonshot.cn.')}>
    <label className="nut-field">
      <span>{t('API key')}</span>
      <div style={{ display: 'flex', gap: 6 }}>
        <input type="text" value={cfg.apiKey}
          onChange={e => field('apiKey', e.target.value)}
          placeholder="sk-..." autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          style={show ? {} : { WebkitTextSecurity: 'disc' }} />
        <button type="button" className="chip" style={{ flex: 'none' }}
          onClick={() => setShow(v => !v)} aria-label={show ? t('Hide') : t('Show')}>
          {show ? t('Hide') : t('Show')}
        </button>
      </div>
    </label>
    <label className="nut-field">
      <span>{t('Model')}</span>
      <input type="text" value={cfg.model} onChange={e => field('model', e.target.value)}
        placeholder={DEFAULT_AI.model} autoComplete="off" autoCorrect="off" spellCheck={false} />
    </label>
    <label className="nut-field">
      <span>{t('API endpoint')}</span>
      <input type="text" value={cfg.baseUrl} onChange={e => field('baseUrl', e.target.value)}
        placeholder={DEFAULT_AI.baseUrl} autoComplete="off" autoCorrect="off" spellCheck={false} />
    </label>
    <div className="row" style={{ gap: 8, marginTop: 12 }}>
      <Button variant="primary" onClick={save}>{t('Save')}</Button>
      <Button disabled={status === 'testing' || !cfg.apiKey.trim()} onClick={test}>
        {status === 'testing' ? t('Connecting…') : t('Test connection')}
      </Button>
    </div>
    {msg && <div className="small" style={{ marginTop: 10, color: status === 'error' ? 'var(--red)' : status === 'ok' ? 'var(--green)' : 'var(--label-2)' }}>{msg}</div>}
  </Section>
}
