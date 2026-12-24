// Home card + detail sheet: body profile (height, weight, waist, ...) with derived metrics,
// a trend chart, and a live daily calorie goal shared with the nutrition card.
// All data stays in this browser (lib/body-profile.js → localStorage `gym_body_v1`).
import { useEffect, useState } from 'react'
import { t } from '../lib/i18n.js'
import { todayISO, fmtNum, fmtDate } from '../lib/format.ts'
import {
  loadBody, saveProfileFields, upsertEntry, removeEntry, deriveBody,
  latestEntry, ACTIVITY, AIM,
} from '../lib/body-profile.js'
import { BODY_EVENT } from '../lib/body-profile.js'
import CardHead from './CardHead.jsx'
import Icon from './Icon.jsx'
import LineChart from './LineChart.jsx'
import { Button, Segmented } from './ui.jsx'
import { useUI } from '../store/useUI.js'
import './NutritionCard.css'

const fmt = v => v == null ? '–' : fmtNum(v)

function BodySheet({ onChanged }) {
  const [p, setP] = useState(loadBody)
  const [d, setD] = useState(todayISO)
  const [form, setForm] = useState(() => {
    const e = (loadBody().entries || []).find(x => x.d === todayISO()) || {}
    return { weight: e.weight ?? '', waist: e.waist ?? '', bodyFat: e.bodyFat ?? '', chest: e.chest ?? '', hips: e.hips ?? '', arm: e.arm ?? '' }
  })
  const [metric, setMetric] = useState('weight')

  const derived = deriveBody(p)
  const setField = (key, value) => {
    const next = saveProfileFields(p, { [key]: value === '' ? null : Number(value) || (key === 'sex' ? value : null) })
    setP(next)
    onChanged?.(next)
  }
  const setChoice = (key, value) => {
    const next = saveProfileFields(p, { [key]: value })
    setP(next)
    onChanged?.(next)
  }

  const changeDay = iso => {
    setD(iso)
    const e = (p.entries || []).find(x => x.d === iso) || {}
    setForm({
      weight: e.weight ?? '', waist: e.waist ?? '', bodyFat: e.bodyFat ?? '',
      chest: e.chest ?? '', hips: e.hips ?? '', arm: e.arm ?? '',
    })
  }
  const saveEntry = () => {
    const next = upsertEntry(p, { d, ...form })
    setP(next)
    onChanged?.(next)
  }
  const delEntry = iso => {
    const next = removeEntry(p, iso)
    setP(next)
    onChanged?.(next)
    if (iso === d) changeDay(iso)
  }

  const field = (key, value) => setForm(f => ({ ...f, [key]: value }))
  const series = (p.entries || []).filter(e => e[metric] > 0)
    .map(e => ({ t: new Date(e.d + 'T12:00:00').getTime(), y: e[metric], d: e.d }))
  const unit = metric === 'bodyFat' ? '%' : 'cm'
  const showWeightUnit = metric === 'weight'
  const chartUnit = showWeightUnit ? 'kg' : unit

  return <div className="nut-sheet body-sheet">
    <h3 className="bp-h">{t('Body profile')}</h3>
    <div className="small muted" style={{ marginBottom: 8 }}>{t('Fill in your basics and check-ins. BMI, body fat, BMR, daily burn and your daily calorie target are calculated automatically.')}</div>

    <div className="bp-grid">
      <label className="nut-field"><span>{t('Height (cm)')}</span>
        <input type="number" min="80" max="250" value={p.height ?? ''} onChange={e => setField('height', e.target.value)} placeholder="175" /></label>
      <label className="nut-field"><span>{t('Age')}</span>
        <input type="number" min="10" max="100" value={p.age ?? ''} onChange={e => setField('age', e.target.value)} placeholder="30" /></label>
    </div>
    <div className="bp-grid">
      <label className="nut-field"><span>{t('Sex')}</span>
        <select value={p.sex} onChange={e => setChoice('sex', e.target.value)}>
          <option value="male">{t('Male')}</option><option value="female">{t('Female')}</option>
        </select></label>
      <label className="nut-field"><span>{t('Activity level')}</span>
        <select value={p.activity} onChange={e => setChoice('activity', e.target.value)}>
          {Object.keys(ACTIVITY).map(k => <option key={k} value={k}>{t('Activity ' + k)}</option>)}
        </select></label>
    </div>
    <label className="nut-field"><span>{t('Goal')}</span>
      <Segmented value={p.aim} onChange={v => setChoice('aim', v)}
        options={Object.keys(AIM).map(k => ({ value: k, label: t('Aim ' + k) }))} /></label>

    <div className="bp-sub">{t('Body check-in')}</div>
    <label className="nut-field"><span>{t('Date')}</span>
      <input type="date" value={d} max={todayISO()} onChange={e => e.target.value && changeDay(e.target.value)} /></label>
    <div className="bp-grid">
      <label className="nut-field"><span>{t('Weight (kg)')}</span><input type="number" min="20" max="400" step="0.1" value={form.weight} onChange={e => field('weight', e.target.value)} placeholder="70" /></label>
      <label className="nut-field"><span>{t('Waist (cm)')}</span><input type="number" min="30" max="200" step="0.1" value={form.waist} onChange={e => field('waist', e.target.value)} placeholder="80" /></label>
      <label className="nut-field"><span>{t('Body fat (%)')}</span><input type="number" min="3" max="70" step="0.1" value={form.bodyFat} onChange={e => field('bodyFat', e.target.value)} placeholder={t('Auto')} /></label>
      <label className="nut-field"><span>{t('Chest (cm)')}</span><input type="number" min="40" max="200" step="0.1" value={form.chest} onChange={e => field('chest', e.target.value)} /></label>
      <label className="nut-field"><span>{t('Hips (cm)')}</span><input type="number" min="40" max="200" step="0.1" value={form.hips} onChange={e => field('hips', e.target.value)} /></label>
      <label className="nut-field"><span>{t('Arm (cm)')}</span><input type="number" min="15" max="80" step="0.1" value={form.arm} onChange={e => field('arm', e.target.value)} /></label>
    </div>
    <div className="row" style={{ gap: 8, marginTop: 10 }}>
      <Button variant="primary" onClick={saveEntry}>{t('Save check-in')}</Button>
    </div>

    {derived && <div className="bp-derived">
      <div className="bp-sub">{t('Derived metrics')}</div>
      <div className="bp-kpis">
        <div><span>{t('BMI')}</span><b>{fmt(derived.bmi)}</b></div>
        <div><span>{t('Body fat (est.)')}</span><b>{fmt(derived.bodyFat)}%</b></div>
        <div><span>{t('BMR')}</span><b>{fmt(derived.bmr)} <small>kcal</small></b></div>
        <div><span>{t('Daily burn')}</span><b>{fmt(derived.tdee)} <small>kcal</small></b></div>
        <div className="acc"><span>{t('Daily target')}</span><b>{fmt(derived.autoGoal)} <small>kcal</small></b></div>
        <div><span>{t('Ideal weight')}</span><b>{fmt(derived.idealLow)}–{fmt(derived.idealHigh)} <small>kg</small></b></div>
        {derived.whtr != null && <div><span>{t('Waist-to-height')}</span><b>{fmt(derived.whtr)}</b></div>}
        <div><span>{t('Suggested macros')}</span><b>{fmt(derived.protein)}/{fmt(derived.carbs)}/{fmt(derived.fat)} <small>g</small></b></div>
      </div>
      <div className="small dim" style={{ marginTop: 6 }}>{t('These are estimates from your entries, not medical advice.')}</div>
    </div>}

    <div className="bp-sub">{t('Trend')}</div>
    <Segmented value={metric} onChange={setMetric}
      options={[{ value: 'weight', label: t('Body weight') }, { value: 'waist', label: t('Waist') }, { value: 'bodyFat', label: t('Body fat') }]} />
    <div style={{ marginTop: 10 }}>
      <LineChart points={series} unit={chartUnit} h={160}
        ariaLabel={t('{0} trend', metric === 'weight' ? t('Body weight') : metric === 'waist' ? t('Waist') : t('Body fat'))} />
    </div>

    {!!(p.entries || []).length && <div className="bp-history">
      <div className="bp-sub">{t('Check-in history')}</div>
      {(p.entries || []).slice().reverse().map(e => <div key={e.d} className="bp-row">
        <div className="small"><b>{fmtDate(e.d)}</b> · {t('Body weight')} {fmt(e.weight)}kg{e.waist ? ' · ' + t('Waist') + ' ' + fmt(e.waist) + 'cm' : ''}{e.bodyFat ? ' · ' + fmt(e.bodyFat) + '%' : ''}</div>
        <button type="button" className="iconbtn" style={{ width: 26, height: 26 }} onClick={() => delEntry(e.d)} aria-label={t('Delete')}><Icon name="trash" /></button>
      </div>)}
    </div>}
  </div>
}

export default function BodyProfileCard() {
  const [p, setP] = useState(loadBody)
  const openSheet = useUI(s => s.openSheet)
  const derived = deriveBody(p)
  const last = latestEntry(p)

  useEffect(() => {
    const onBody = () => setP(loadBody())
    window.addEventListener(BODY_EVENT, onBody)
    return () => window.removeEventListener(BODY_EVENT, onBody)
  }, [])

  return <div className="card nut-card bp-card">
    <CardHead icon="body" tint="var(--blue)" eyebrow={t('Body')} title={t('Body profile')}
      action={<button type="button" className="chip" onClick={open}>{t('Open')} <Icon name="chevronRight" /></button>} />
    {derived ? <div className="bp-summary">
      <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
        <div><div className="small muted">{t('Body weight')}</div><div className="big" style={{ fontSize: 'var(--fs-title2, 22px)' }}>{fmt(last?.weight)} <span className="muted small">kg</span></div></div>
        <div><div className="small muted">{t('BMI')}</div><div className="big" style={{ fontSize: 'var(--fs-title2, 22px)' }}>{fmt(derived.bmi)}</div></div>
        <div><div className="small muted">{t('Body fat (est.)')}</div><div className="big" style={{ fontSize: 'var(--fs-title2, 22px)' }}>{fmt(derived.bodyFat)}<span className="muted small">%</span></div></div>
      </div>
      <div className="small muted" style={{ marginTop: 6 }}>{t('Daily target from body data')}: <b>{fmt(derived.autoGoal)} kcal</b> · {t('BMR')} {fmt(derived.bmr)} · {t('Daily burn')} {fmt(derived.tdee)}</div>
    </div> : <div className="small muted" style={{ padding: '6px 0' }}>
      {t('Add your height, age and a weigh-in to calculate BMI, body fat and your daily calorie target.')}
    </div>}
  </div>

  function open() {
    openSheet(close => <BodySheet onChanged={() => setP(loadBody())} />, { wide: true })
  }
}
