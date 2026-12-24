// Stats → daily overview: three filters (Training / Weight / Diet), each shading a 12-month
// calendar by that day's data. Tapping a day shows all three dimensions for that day.
// Training reads S.workouts, weight reads S.bodyweight + the body profile, diet reads gym_nutrition_v1.
import { useEffect, useRef, useState } from 'react'
import { fmtVol, isoOf, todayISO, MONTHS, weekStartOf, weekDayOffset, fmtDate, fmtNum } from '../lib/format.ts'
import { workoutDay, workoutDuration, sessionVolume } from '../lib/history.ts'
import { loadBody } from '../lib/body-profile.js'
import { loadNutrition, totalsOn } from '../lib/nutrition.js'
import { t } from '../lib/i18n.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { Segmented } from './ui.jsx'
import { useUI } from '../store/useUI.js'
import './DailyOverview.css'

const FILTERS = [
  { value: 'training', label: 'Training', color: 'var(--acc)' },
  { value: 'weight', label: 'Body weight', color: 'var(--blue)' },
  { value: 'diet', label: 'Diet', color: 'var(--orange)' },
]

// Aggregate one value per day for each of the three dimensions.
function buildDays(S) {
  const training = {}, weight = {}, diet = {}
  ;(S.workouts || []).forEach(w => {
    const day = workoutDay(w)
    if (!day) return
    const a = training[day] = training[day] || { n: 0, min: 0, vol: 0 }
    a.n++
    a.min += Math.max(0, Math.round(workoutDuration(w) / 60000))
    a.vol += sessionVolume(w, S)
  })
  for (const b of (S.bodyweight || [])) {
    if (b?.d && Number(b.w) > 0) weight[b.d] = Math.round(Number(b.w) * 10) / 10
  }
  for (const e of (loadBody().entries || [])) {
    if (e?.d && e.weight > 0) weight[e.d] = e.weight
  }
  const nut = loadNutrition()
  for (const m of (nut.meals || [])) {
    if (!m?.d) continue
    const a = diet[m.d] = diet[m.d] || { kcal: 0, carbs: 0, protein: 0, fat: 0 }
    a.kcal += Number(m.kcal) || 0
    a.carbs += Number(m.carbs) || 0
    a.protein += Number(m.protein) || 0
    a.fat += Number(m.fat) || 0
  }
  return { training, weight, diet }
}

function daySummary(iso, days, goal) {
  const tr = days.training[iso]
  const w = days.weight[iso]
  const dt = days.diet[iso]
  return { iso, tr, w, dt, goal }
}

function DaySheet({ info, unit }) {
  const { iso, tr, w, dt, goal } = info
  return <div className="do-sheet">
    <h3>{fmtDate(iso, true, true)}</h3>
    <div className="do-lines">
      <div className="do-line"><span className="dot" style={{ background: 'var(--acc)' }} />
        <b>{t('Training')}</b>
        <span>{tr ? `${t('{0} workout', '{0} workouts', tr.n)} · ${t('{0} min', tr.min)} · ${fmtVol(Math.round(tr.vol), unit)}` : t('No training logged')}</span>
      </div>
      <div className="do-line"><span className="dot" style={{ background: 'var(--blue)' }} />
        <b>{t('Body weight')}</b>
        <span>{w ? fmtNum(w) + ' kg' : t('No weigh-in')}</span>
      </div>
      <div className="do-line"><span className="dot" style={{ background: 'var(--orange)' }} />
        <b>{t('Diet')}</b>
        <span>{dt ? `${fmtNum(dt.kcal)} kcal · ${t('Carbs')} ${fmtNum(dt.carbs)}g · ${t('Protein')} ${fmtNum(dt.protein)}g · ${t('Fat')} ${fmtNum(dt.fat)}g` : t('No meals logged')}</span>
      </div>
      {goal && dt && <div className="small dim" style={{ marginTop: 6 }}>
        {t('Goal')} {fmtNum(goal)} kcal · {dt.kcal > goal ? t('{0} over', fmtNum(dt.kcal - goal)) : t('{0} left', fmtNum(goal - dt.kcal))}
      </div>}
    </div>
  </div>
}

export default function DailyOverview({ S, goal }) {
  const wrapRef = useRef(null)
  const [active, setActive] = useState('training')
  const [days, setDays] = useState(() => buildDays(S))
  const openSheet = useUI(s => s.openSheet)

  useEffect(() => {
    setDays(buildDays(S))
  }, [S.workouts, S.bodyweight, goal])

  useEffect(() => {
    const id = requestAnimationFrame(() => { if (wrapRef.current) wrapRef.current.scrollLeft = wrapRef.current.scrollWidth })
    return () => cancelAnimationFrame(id)
  }, [])

  const valueOf = (dim, iso) => {
    const d = days[dim][iso]
    if (dim === 'training') return d ? d.min : 0
    if (dim === 'weight') return d || 0
    if (dim === 'diet') return d ? d.kcal : 0
    return 0
  }
  const titleOf = (dim, iso) => {
    const v = valueOf(dim, iso)
    if (!v) return iso
    if (dim === 'training') { const a = days.training[iso]; return `${iso} · ${t('{0} workout', '{0} workouts', a.n)} · ${t('{0} min', a.min)} · ${fmtVol(Math.round(a.vol), S.unit)}` }
    if (dim === 'weight') return `${iso} · ${fmtNum(v)} kg`
    const a = days.diet[iso]
    return `${iso} · ${fmtNum(a.kcal)} kcal · ${t('Carbs')} ${fmtNum(a.carbs)}g · ${t('Protein')} ${fmtNum(a.protein)}g · ${t('Fat')} ${fmtNum(a.fat)}g`
  }

  const values = Object.keys(days[active]).map(iso => valueOf(active, iso)).filter(v => v > 0).sort((a, b) => a - b)
  const q = p => (values.length ? values[Math.min(values.length - 1, Math.floor(p * values.length))] : 0)
  const t1 = q(0.25), t2 = q(0.5), t3 = q(0.75)
  const level = v => !v ? 0 : v >= t3 ? 4 : v >= t2 ? 3 : v >= t1 ? 2 : 1

  const today = new Date(); today.setHours(12, 0, 0, 0)
  const ws = weekStartOf(S)
  const end = new Date(today); end.setDate(today.getDate() - weekDayOffset(today.getDay(), ws))
  const start = new Date(end); start.setDate(end.getDate() - 52 * 7)
  const dayLabels = Array(7).fill(null)
  dayLabels[weekDayOffset(1, ws)] = 'Mon'
  dayLabels[weekDayOffset(3, ws)] = 'Wed'
  dayLabels[weekDayOffset(5, ws)] = 'Fri'

  const months = [], cols = []
  let lastMonth = -1
  for (let wk = 0; wk <= 52; wk++) {
    const colStart = new Date(start); colStart.setDate(start.getDate() + wk * 7)
    const mo = colStart.getMonth()
    const showM = mo !== lastMonth && colStart.getDate() <= 7 && wk < 51
    months.push(<span key={wk}>{showM ? t(MONTHS[mo]) : ''}</span>)
    if (colStart.getDate() <= 7) lastMonth = mo
    const cells = []
    for (let d = 0; d < 7; d++) {
      const day = new Date(colStart); day.setDate(colStart.getDate() + d)
      const key = isoOf(day)
      const v = valueOf(active, key)
      const cls = 'hm-c do-c l' + level(v) + (key === todayISO() ? ' today' : '') + (day > today ? ' future' : '')
      cells.push(<div key={d} className={cls} title={titleOf(active, key)}
        {...tappable(() => openSheet(close => <DaySheet info={daySummary(key, days, goal)} unit={S.unit} />, { wide: false }))} />)
    }
    cols.push(<div key={wk} className="hm-col">{cells}</div>)
  }

  const [less, more] = active === 'training' ? [t('Less time'), t('More time')]
    : active === 'weight' ? [t('Light'), t('Heavy')] : [t('Less kcal'), t('More kcal')]

  const color = FILTERS.find(f => f.value === active)?.color || 'var(--acc)'

  return <div style={{ '--do-color': color }}>
    <Segmented value={active} onChange={setActive}
      options={FILTERS.map(f => ({ value: f.value, label: t(f.label) }))} />
    <div className="hm-wrap" ref={wrapRef}>
      <div className="hm-months" style={{ marginInlineStart: 30 }}>{months}</div>
      <div className="hm-body">
        <div className="hm-days">{dayLabels.map((lbl, i) => <span key={i}>{lbl ? t(lbl) : ''}</span>)}</div>
        <div className="hm-grid">{cols}</div>
      </div>
    </div>
    <div className="hm-legend">{less} <div className="hm-c l0" /><div className="hm-c l1" /><div className="hm-c l2" /><div className="hm-c l3" /><div className="hm-c l4" /> {more}</div>
  </div>
}
