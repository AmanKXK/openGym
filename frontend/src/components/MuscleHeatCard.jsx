import { useMemo, useState } from 'react'
import { todayISO, weekStartOf, fmtNum } from '../lib/format.ts'
import { muscleBalanceWindow, loadOfWorkouts, levelsOf, rankOf, MUSCLE_NAME } from '../lib/muscles.ts'
import { t } from '../lib/i18n.js'
import BodyMap from './BodyMap.jsx'
import { MenuButton } from './ui.jsx'

// Training heat map: the same body geometry as the exercise library's "Explore muscles",
// shaded by how much you trained each muscle in a chosen period. Light green (a little)
// climbs through yellow and orange to deep red (a lot), so colour reads as intensity at
// a glance rather than as an accent tint. Kept as its own card in Stats so it can be
// arranged / hidden with the rest of the cards (lib/page-layout.js).
const PERIODS = [
  { value: 7, label: 'This week' },
  { value: 30, label: 'Last 30 days' },
  { value: 90, label: 'Last 90 days' },
  { value: 365, label: 'Last 12 months' },
  { value: 0, label: 'All' },
]

export function MuscleHeatLegend() {
  return <div className="hm-legend hm-heat" aria-label={`${t('Less')} ${t('More')}`}>
    <span>{t('Less')}</span>
    <div className="hm-c l0" /><div className="hm-c l1" /><div className="hm-c l2" />
    <div className="hm-c l3" /><div className="hm-c l4" />
    <span>{t('More')}</span>
  </div>
}

export default function MuscleHeatCard({ S, now = Date.now() }) {
  const [win, setWin] = useState(30)   // default period: last 30 days
  const [sel, setSel] = useState(null)
  const toggleSel = m => setSel(s => (s === m ? null : m))
  const workouts = S.workouts || []

  // Same window rules as the Sets view (lib/muscles.ts): 7 = this week on the profile's
  // weekday, 0 = everything, otherwise the last `win` days.
  const inWin = useMemo(
    () => muscleBalanceWindow(workouts, win, now, todayISO(), weekStartOf(S)),
    [workouts, win, now, S.weekStart],
  )
  const done = useMemo(() => loadOfWorkouts(inWin), [inWin])
  const levels = useMemo(() => levelsOf(done), [done])
  const { worked } = useMemo(() => rankOf(done), [done])
  const max = worked.length ? done[worked[0]] : 0
  const top = worked.slice(0, 3)
  const periodLabel = (PERIODS.find(p => p.value === win) || PERIODS[1]).label

  return <div className="card muscle-heat-card" id="muscle-heat" data-muscle-heat>
    <div className="row between" style={{ marginBottom: 8 }}>
      <h2 style={{ margin: 0 }}>{t('Muscle heatmap')}</h2>
      <MenuButton title={t('Period')} value={win}
        options={PERIODS.map(p => ({ value: p.value, label: t(p.label) }))}
        onChange={v => { setWin(v); setSel(null) }} />
    </div>
    <div className="small dim" style={{ marginBottom: 10 }}>
      {t('Shaded by training volume ({0}): light green to deep red.', t(periodLabel))}
    </div>

    <BodyMap className="tappable hm-heat" levels={levels} body={S.body}
      selected={sel} onMuscle={toggleSel} />
    <MuscleHeatLegend />

    {inWin.length === 0 || max <= 0
      ? <div className="muted small" style={{ marginTop: 10 }}>{t('No workouts in this period yet.')}</div>
      : <>
        {sel && <div className="mh-detail" style={{ marginTop: 10 }}>
          <b>{t(MUSCLE_NAME[sel])}</b>
          <span>{t('{0} sets', fmtNum(done[sel] || 0))} · {Math.round((done[sel] || 0) / max * 100)}% {t('of peak')}</span>
        </div>}
        {top.length > 0 && <div className="mh-top" style={{ marginTop: 10 }}>
          <span className="small dim">{t('Most trained')}</span>
          <div className="chips" style={{ marginTop: 6 }}>
            {top.map((m, i) => <button type="button" key={m}
              className={'chip' + (sel === m ? ' on' : '')} aria-pressed={sel === m}
              onClick={() => toggleSel(m)}>
              <span className="mh-dot" style={{ background: 'var(--mh-l' + (levels[m] || 1) + ')' }} />
              {t(MUSCLE_NAME[m])} <span className="dim">{fmtNum(done[m])}</span>
            </button>)}
          </div>
        </div>}
      </>}
  </div>
}
