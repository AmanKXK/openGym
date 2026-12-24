// Home card: daily diet (available / eaten kcal + macros) + one "Log a meal" entry that offers
// camera / image / text, all analysed by Kimi via the single global key (Settings → Kimi AI).
// The daily calorie target follows the body profile live unless overridden manually.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { t } from '../lib/i18n.js'
import { todayISO, isoOf, fmtNum } from '../lib/format.ts'
import { useUI } from '../store/useUI.js'
import { hasAIKey, friendlyAIError } from '../lib/ai.js'
import { loadBody, derivedGoal, BODY_EVENT } from '../lib/body-profile.js'
import {
  loadNutrition, mealsOn, totalsOn, setGoal, addMeal, removeMeal,
  shrinkImage, analyzeMealImage, analyzeMealText,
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

// Controlled review sheet: every field is React state so typing/pasting (incl. Chinese IME) works.
function MealReviewSheet({ preview, onSave, onDiscard }) {
  const [r, setR] = useState(() => ({ ...preview.result }))
  const field = (key, value) => setR(prev => ({ ...prev, [key]: value }))
  return <div className="nut-sheet">
    <div className="nut-sheet-head"><h3>{t('This meal')}</h3></div>
    <div className="nut-preview-row">
      {preview.dataUrl && <img src={preview.dataUrl} alt="" className="nut-thumb" />}
      <label className="nut-field" style={{ flex: 1 }}>
        <span>{t('Meal name')}</span>
        <input type="text" value={r.name} onChange={e => field('name', e.target.value)} />
      </label>
    </div>
    <div className="nut-num-grid">
      {[{ key: 'kcal', label: 'kcal' }, ...MACROS].map(f => <label key={f.key} className="nut-field">
        <span>{f.label}</span>
        <input type="number" min="0" value={r[f.key]} onChange={e => field(f.key, e.target.value)} />
      </label>)}
    </div>
    {r.comment && <div className="nut-note"><b>{t('Comment')}:</b> {r.comment}</div>}
    {r.advice && <div className="nut-note"><b>{t('Advice')}:</b> {r.advice}</div>}
    <div className="row" style={{ gap: 8, marginTop: 12 }}>
      <Button variant="primary" onClick={() => onSave(r)}>{t('Save meal')}</Button>
      <Button onClick={onDiscard}>{t('Discard')}</Button>
    </div>
  </div>
}

// The "Log a meal" chooser: take a photo, pick an image, or type what you ate (AI fills it in).
function LogMealSheet({ busy, onPhoto, onImage, onText }) {
  const [text, setText] = useState('')
  const [showText, setShowText] = useState(false)
  return <div className="nut-sheet">
    <div className="nut-sheet-head"><h3>{t('Log a meal')}</h3></div>
    <div className="small muted" style={{ marginBottom: 10 }}>{t('Choose how to record this meal. Kimi will estimate the calories and macros.')}</div>
    <div className="log-choices">
      <button type="button" className="log-choice" disabled={busy} onClick={onPhoto}>
        <Icon name="camera" /><span>{t('Take photo')}</span>
      </button>
      <button type="button" className="log-choice" disabled={busy} onClick={onImage}>
        <Icon name="image" /><span>{t('Choose image')}</span>
      </button>
      <button type="button" className="log-choice" disabled={busy} onClick={() => setShowText(v => !v)}>
        <Icon name="note" /><span>{t('Type text')}</span>
      </button>
    </div>
    {showText && <div style={{ marginTop: 12 }}>
      <label className="nut-field"><span>{t('Describe this meal')}</span>
        <textarea rows={3} value={text} onChange={e => setText(e.target.value)}
          placeholder={t('e.g. a bowl of beef noodles and an egg')}
          style={{ width: '100%', boxSizing: 'border-box', background: 'var(--surface-2)', color: 'var(--label)', border: 0, borderRadius: 10, padding: '9px 11px', font: 'inherit', resize: 'vertical' }} />
      </label>
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <Button variant="primary" disabled={busy || !text.trim()} onClick={() => onText(text)}>
          {busy ? t('Analyzing…') : t('AI analyze')}
        </Button>
      </div>
    </div>}
  </div>
}

export default function NutritionCard() {
  const [n, setN] = useState(loadNutrition)
  const [body, setBody] = useState(loadBody)
  const [date, setDate] = useState(todayISO)
  const [goalDraft, setGoalDraft] = useState('')
  const [editingGoal, setEditingGoal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null) // { dataUrl, result }
  const camRef = useRef(null)
  const fileRef = useRef(null)
  const openSheet = useUI(s => s.openSheet)
  const nav = useNavigate()

  useEffect(() => {
    const onBody = () => setBody(loadBody())
    window.addEventListener(BODY_EVENT, onBody)
    return () => window.removeEventListener(BODY_EVENT, onBody)
  }, [])

  const totals = totalsOn(n, date)
  const meals = mealsOn(n, date)
  const autoGoal = derivedGoal(body)
  const goal = n.goal != null ? n.goal : autoGoal
  const available = goal ? goal - totals.kcal : null
  const pct = goal ? Math.round(totals.kcal / goal * 100) : 0
  const over = goal && totals.kcal > goal

  const startEditGoal = () => {
    setGoalDraft(goal ? String(goal) : '')
    setEditingGoal(true)
  }
  const commitGoal = () => {
    setEditingGoal(false)
    const raw = goalDraft.trim()
    // Blank + Enter/Save restores the automatic target derived from the body profile.
    setN(setGoal(n, raw === '' ? null : Number(raw)))
  }

  const handleFile = async file => {
    if (!file) return
    setError('')
    if (!hasAIKey()) {
      setError(t('Set your Kimi API key in Settings → Kimi AI first, then log the meal again.'))
      return
    }
    setBusy(true)
    try {
      const { dataUrl } = await shrinkImage(file)
      const result = await analyzeMealImage(dataUrl)
      setPreview({ dataUrl, result })
    } catch (e) {
      setError(friendlyAIError(e?.message || '', t('Could not analyze this photo.')))
    } finally {
      setBusy(false)
      if (camRef.current) camRef.current.value = ''
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const handleText = async text => {
    setError('')
    setBusy(true)
    try {
      const result = await analyzeMealText(text)
      openSheet(close => <MealReviewSheet preview={{ dataUrl: '', result }}
        onSave={r => { setN(addMeal(n, { ...r, d: date })); close() }}
        onDiscard={close} />)
    } catch (e) {
      setError(friendlyAIError(e?.message || '', t('Could not analyze this meal.')))
    } finally { setBusy(false) }
  }

  const logMeal = () => {
    setError('')
    openSheet(close => <LogMealSheet
      busy={busy}
      onPhoto={() => { close(); camRef.current?.click() }}
      onImage={() => { close(); fileRef.current?.click() }}
      onText={async text => { close(); await handleText(text) }}
    />)
  }

  const savePreview = r => {
    if (!preview || !r) return
    setN(addMeal(n, { ...r, d: date, photo: preview.dataUrl }))
    setPreview(null)
  }

  useEffect(() => {
    if (!preview) return
    openSheet(close => <MealReviewSheet
      preview={preview}
      onSave={r => { savePreview(r); close() }}
      onDiscard={() => { setPreview(null); close() }}
    />)
  }, [preview]) // eslint-disable-line react-hooks/exhaustive-deps

  const shiftDay = delta => {
    const d = new Date(date + 'T12:00:00')
    d.setDate(d.getDate() + delta)
    setDate(isoOf(d))
  }

  return <div className="card nut-card">
    <CardHead icon="camera" tint="var(--orange)" eyebrow={t('Nutrition')} title={t('Daily diet')}
      action={<button type="button" className="iconbtn" onClick={() => nav('/settings/kimi')} aria-label={t('Kimi AI setup')} title={t('Kimi AI setup')}><Icon name="gear" /></button>} />

    <div className="nut-date-row">
      <button type="button" className="iconbtn" style={{ width: 30, height: 30 }} onClick={() => shiftDay(-1)} aria-label={t('Previous day')}><Icon name="chevronLeft" /></button>
      <input type="date" className="nut-date" value={date} max={todayISO()} onChange={e => e.target.value && setDate(e.target.value)} aria-label={t('Date')} />
      <button type="button" className="iconbtn" style={{ width: 30, height: 30 }} onClick={() => shiftDay(1)} disabled={date >= todayISO()} aria-label={t('Next day')}><Icon name="chevronRight" /></button>
      {date !== todayISO() && <button type="button" className="chip" onClick={() => setDate(todayISO())}>{t('Today')}</button>}
    </div>

    <div className="nut-budget">
      <div className="nut-budget-cell">
        <div className="small muted">{over ? t('Over') : t('Available')}</div>
        <div className="big" style={{ color: over ? 'var(--red)' : undefined }}>{fmtNum(Math.abs(available ?? 0))} <span className="muted" style={{ fontSize: 'var(--fs-callout)' }}>kcal</span></div>
      </div>
      <div className="nut-budget-cell">
        <div className="small muted">{t('Eaten')}</div>
        <div className="big">{fmtNum(totals.kcal)} <span className="muted" style={{ fontSize: 'var(--fs-callout)' }}>kcal</span></div>
      </div>
    </div>
    <div className="row between small muted" style={{ marginBottom: 8 }}>
      <span>{t('Goal')} {goal ? fmtNum(goal) + ' kcal' : '–'}{n.goal == null && autoGoal ? ' · ' + t('From body profile') : ''}</span>
      {editingGoal ? <div className="row" style={{ gap: 4 }}>
        <input type="number" min="0" className="nut-goal-in" value={goalDraft} onChange={e => setGoalDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') commitGoal() }} autoFocus aria-label={t('Daily calorie goal')} />
        <button type="button" className="chip acc" onClick={commitGoal}>{t('OK')}</button>
      </div> : <button type="button" className="chip" onClick={startEditGoal}>
        <Icon name="target" /> {t('Edit goal')}
      </button>}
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
    <div style={{ marginTop: 12 }}>
      <Button variant="primary" icon="camera" disabled={busy} onClick={logMeal} style={{ width: '100%' }}>
        {busy ? t('Analyzing…') : t('Log a meal')}
      </Button>
    </div>
    {!hasAIKey() && <div className="small muted" style={{ marginTop: 8 }}>
      {t('Set your Kimi API key once in Settings → Kimi AI to enable meal logging and all AI features.')}
    </div>}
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
