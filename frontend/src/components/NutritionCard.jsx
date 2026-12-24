// Home card: daily calorie budget + intake (kcal / carbs / protein / fat) + Kimi photo meal logging.
//
// Kept self-contained (own localStorage key in lib/nutrition.js, own CSS) so it drops into Home
// without touching the synced profile state or its test suite. Works in the browser/PWA build:
// the photo goes straight to Kimi's OpenAI-compatible vision endpoint from the user's browser,
// with the API key stored only in this browser (never in the repo or on a server).
import { useEffect, useRef, useState } from 'react'
import { t } from '../lib/i18n.js'
import { todayISO, isoOf, fmtNum } from '../lib/format.ts'
import { useUI } from '../store/useUI.js'
import {
  loadNutrition, saveNutrition, mealsOn, totalsOn, setGoal, setKimi, addMeal, removeMeal,
  shrinkImage, analyzeMealImage, DEFAULT_KIMI,
} from '../lib/nutrition.js'
import CardHead from './CardHead.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import './NutritionCard.css'

const MACROS = [
  { key: 'carbs', label: 'Carbs', color: 'var(--orange)' },
  { key: 'protein', label: 'Protein', color: 'var(--blue)' },
  { key: 'fat', label: 'Fat', color: 'var(--purple)' },
]

export default function NutritionCard() {
  const [n, setN] = useState(loadNutrition)
  const [date, setDate] = useState(todayISO)
  const [goalDraft, setGoalDraft] = useState(() => n.goal == null ? '' : String(n.goal))
  const [editingGoal, setEditingGoal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null) // { dataUrl, result } while reviewing a shot
  const camRef = useRef(null)
  const fileRef = useRef(null)
  const openSheet = useUI(s => s.openSheet)

  // Keep the goal input in sync when the stored goal changes (e.g. another tab).
  useEffect(() => { setGoalDraft(n.goal == null ? '' : String(n.goal)) }, [n.goal])

  const totals = totalsOn(n, date)
  const meals = mealsOn(n, date)
  const goal = n.goal
  const pct = goal ? Math.round(totals.kcal / goal * 100) : 0
  const over = goal && totals.kcal > goal

  const commitGoal = () => {
    setEditingGoal(false)
    setN(setGoal(n, goalDraft))
  }

  const openKeySheet = () => {
    let draft = { ...DEFAULT_KIMI, ...(n.kimi || {}) }
    openSheet(close => <div className="nut-sheet">
      <div className="nut-sheet-head">
        <h3>{t('Kimi AI setup')}</h3>
        <button type="button" className="iconbtn" onClick={close} aria-label={t('Close')}><Icon name="xmark" /></button>
      </div>
      <p className="small muted">{t('Your API key stays in this browser only, never in the app or a server. Get one at platform.moonshot.cn.')}</p>
      <label className="nut-field">
        <span>{t('API key')}</span>
        <input type="password" value={draft.apiKey} onChange={e => { draft = { ...draft, apiKey: e.target.value } }} placeholder="sk-..." autoComplete="off" />
      </label>
      <label className="nut-field">
        <span>{t('Model')}</span>
        <input type="text" value={draft.model} onChange={e => { draft = { ...draft, model: e.target.value } }} placeholder={DEFAULT_KIMI.model} />
      </label>
      <label className="nut-field">
        <span>{t('API endpoint')}</span>
        <input type="text" value={draft.baseUrl} onChange={e => { draft = { ...draft, baseUrl: e.target.value } }} placeholder={DEFAULT_KIMI.baseUrl} />
      </label>
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <Button variant="primary" onClick={() => { setN(setKimi(n, draft)); close() }}>{t('Save')}</Button>
        <Button onClick={close}>{t('Cancel')}</Button>
      </div>
    </div>)
  }

  const handleFile = async file => {
    if (!file) return
    setError('')
    if (!(n.kimi?.apiKey || '').trim()) {
      openKeySheet()
      setError(t('Add your Kimi API key first, then take the photo again.'))
      return
    }
    setBusy(true)
    try {
      const { dataUrl } = await shrinkImage(file)
      const result = await analyzeMealImage(dataUrl, n.kimi)
      setPreview({ dataUrl, result })
    } catch (e) {
      const m = e?.message || ''
      if (m === 'NO_KEY') { openKeySheet(); setError(t('Add your Kimi API key first.')) }
      else if (m === 'NETWORK') setError(t('Could not reach Kimi. Check your connection and API endpoint.'))
      else if (m === 'BAD_JSON' || m === 'EMPTY') setError(t('Kimi returned an unexpected answer. Please try again.'))
      else setError(m.startsWith('API_') ? t('Kimi error: {0}', m.slice(4)) : t('Could not analyze this photo.'))
    } finally {
      setBusy(false)
      if (camRef.current) camRef.current.value = ''
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const savePreview = () => {
    if (!preview) return
    setN(addMeal(n, { ...preview.result, d: date, photo: preview.dataUrl }))
    setPreview(null)
  }

  const reviewSheet = () => {
    if (!preview) return
    let r = { ...preview.result }
    openSheet(close => <div className="nut-sheet">
      <div className="nut-sheet-head">
        <h3>{t('This meal')}</h3>
        <button type="button" className="iconbtn" onClick={close} aria-label={t('Close')}><Icon name="xmark" /></button>
      </div>
      <div className="nut-preview-row">
        <img src={preview.dataUrl} alt="" className="nut-thumb" />
        <label className="nut-field" style={{ flex: 1 }}>
          <span>{t('Meal name')}</span>
          <input type="text" value={r.name} onChange={e => { r.name = e.target.value }} />
        </label>
      </div>
      <div className="nut-num-grid">
        {[{ key: 'kcal', label: 'kcal' }, ...MACROS].map(f => <label key={f.key} className="nut-field">
          <span>{f.label}</span>
          <input type="number" min="0" value={r[f.key]} onChange={e => { r[f.key] = e.target.value }} />
        </label>)}
      </div>
      {r.comment && <div className="nut-note"><b>{t('Comment')}:</b> {r.comment}</div>}
      {r.advice && <div className="nut-note"><b>{t('Advice')}:</b> {r.advice}</div>}
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <Button variant="primary" onClick={() => { savePreview(); close() }}>{t('Save meal')}</Button>
        <Button onClick={() => { setPreview(null); close() }}>{t('Discard')}</Button>
      </div>
    </div>)
  }

  // Open the review as soon as a result arrives.
  useEffect(() => { if (preview) reviewSheet() }, [preview]) // eslint-disable-line react-hooks/exhaustive-deps

  const shiftDay = delta => {
    const d = new Date(date + 'T12:00:00')
    d.setDate(d.getDate() + delta)
    setDate(isoOf(d))
  }

  return <div className="card nut-card">
    <CardHead icon="camera" tint="var(--orange)" eyebrow={t('Nutrition')} title={t('Calories & meals')}
      action={<button type="button" className="iconbtn" onClick={openKeySheet} aria-label={t('Kimi AI setup')} title={t('Kimi AI setup')}><Icon name="gear" /></button>} />

    <div className="nut-date-row">
      <button type="button" className="iconbtn" style={{ width: 30, height: 30 }} onClick={() => shiftDay(-1)} aria-label={t('Previous day')}><Icon name="chevronLeft" /></button>
      <input type="date" className="nut-date" value={date} max={todayISO()} onChange={e => e.target.value && setDate(e.target.value)} aria-label={t('Date')} />
      <button type="button" className="iconbtn" style={{ width: 30, height: 30 }} onClick={() => shiftDay(1)} disabled={date >= todayISO()} aria-label={t('Next day')}><Icon name="chevronRight" /></button>
      {date !== todayISO() && <button type="button" className="chip" onClick={() => setDate(todayISO())}>{t('Today')}</button>}
    </div>

    <div className="nut-main">
      <div>
        <div className="big" style={{ color: over ? 'var(--red)' : undefined }}>{fmtNum(totals.kcal)} <span className="muted" style={{ fontSize: 'var(--fs-callout)' }}>kcal</span></div>
        <div className="small muted">{t('Eaten')}{goal ? ' · ' + t('Goal') + ' ' + fmtNum(goal) + (over ? ' · ' + t('{0} over', fmtNum(totals.kcal - goal)) : ' · ' + t('{0} left', fmtNum(goal - totals.kcal))) : ''}</div>
      </div>
      <div className="nut-goal">
        {editingGoal ? <div className="row" style={{ gap: 4 }}>
          <input type="number" min="0" className="nut-goal-in" value={goalDraft} onChange={e => setGoalDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') commitGoal() }} autoFocus aria-label={t('Daily calorie goal')} />
          <button type="button" className="chip acc" onClick={commitGoal}>{t('OK')}</button>
        </div> : <button type="button" className="chip" onClick={() => setEditingGoal(true)}>
          <Icon name="target" /> {goal ? t('Edit goal') : t('Set goal')}
        </button>}
      </div>
    </div>
    <div className="nut-bar"><div className={'nut-bar-fill' + (over ? ' over' : '')} style={{ width: Math.min(100, pct) + '%' }} /></div>

    <div className="nut-macros">
      {MACROS.map(m => <div key={m.key} className="nut-macro">
        <div className="row between small"><span style={{ color: m.color }}>{t(m.label)}</span><b>{fmtNum(totals[m.key])} g</b></div>
        <div className="nut-mbar"><div style={{ width: Math.min(100, totals[m.key] / 100 * 100) + '%', background: m.color }} /></div>
      </div>)}
    </div>

    <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={e => handleFile(e.target.files?.[0])} />
    <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => handleFile(e.target.files?.[0])} />
    <div className="row" style={{ gap: 8, marginTop: 12 }}>
      <Button variant="primary" icon="camera" disabled={busy} onClick={() => camRef.current?.click()}>
        {busy ? t('Analyzing…') : t('Photo meal')}
      </Button>
      <Button icon="image" disabled={busy} onClick={() => fileRef.current?.click()}>{t('Choose image')}</Button>
    </div>
    {error && <div className="small" style={{ color: 'var(--red)', marginTop: 8 }}>{error}</div>}

    {!!meals.length && <div className="nut-meals">
      {meals.map(m => <div key={m.id} className="nut-meal">
        {m.photo && <img src={m.photo} alt="" className="nut-meal-thumb" />}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="row between" style={{ gap: 6 }}>
            <span className="nut-meal-name">{m.name}</span>
            <span className="small" style={{ fontWeight: 600 }}>{fmtNum(m.kcal)} kcal</span>
          </div>
          <div className="small muted">{t('Carbs')} {fmtNum(m.carbs)}g · {t('Protein')} {fmtNum(m.protein)}g · {t('Fat')} {fmtNum(m.fat)}g</div>
          {(m.comment || m.advice) && <div className="small dim nut-meal-note">{[m.comment, m.advice].filter(Boolean).join(' · ')}</div>}
        </div>
        <button type="button" className="iconbtn" style={{ width: 28, height: 28 }} onClick={() => setN(removeMeal(n, m.id))} aria-label={t('Delete meal')}><Icon name="trash" /></button>
      </div>)}
    </div>}
  </div>
}
