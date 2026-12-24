// "Performance report (PDF)": pick a stretch of days, get everything it adds up to on paper
// (lib/report-print.js), plus an optional Kimi AI analysis of the same numbers. Opened from Stats,
// History and Settings > Data.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, tn } from '../lib/i18n.js'
import { todayISO, fmtDate } from '../lib/format.ts'
import { reportRange, inRange, reportData } from '../lib/report.js'
import { printReport } from '../lib/report-print.js'
import { hasAIKey, callKimiJSON } from '../lib/ai.js'
import { useNutritionLink } from './SisterApps.jsx'
import { daysIn } from '../lib/sister-nutrition.js'
import { Button, Segmented, Row } from './ui.jsx'
import DateField from './DateField.jsx'
import './NutritionCard.css'

const AI_SYSTEM = `你是一位专业、友善的健身教练，擅长根据训练数据给出简洁、客观、鼓励为主的分析。
请只输出一个合法 JSON 对象，不要任何解释文字或代码块标记，字段如下：
{
  "summary": "2-3句总体评价（中文，概括这段时间的训练表现）",
  "highlights": ["2-4条亮点，每条一句中文"],
  "suggestions": ["2-4条具体可执行的改进建议，每条一句中文"]
}
原则：
- 只依据给出的数据说话，不要编造没有的数字。
- 语气积极、务实，避免绝对化或医疗建议。
- 全部用简体中文。`

export function ReportSheet({ close }) {
  const S = useStore(s => s.S)
  const nav = useNavigate()
  const today = todayISO()
  const [range, setRange] = useState('4w')
  const [from, setFrom] = useState(() => reportRange('4w', { today }).from)
  const [to, setTo] = useState(today)
  const r = reportRange(range, { from, to, today })
  const count = inRange(S, r).length
  const [ai, setAi] = useState(null) // { busy, error, summary, highlights, suggestions }
  // openNutrition, when this device is linked and the report is allowed to show it: the days are
  // fetched while the sheet is open (printing has to start from the tap, it cannot wait on the network).
  const food = useNutritionLink({ from: r.from, to: r.to })
  const withFood = !!food && food.show.report !== false
  const make = () => {
    const owner = useStore.getState().user?.name || ''
    close()
    printReport(S, { range, from: r.from, to: r.to, owner, nutrition: withFood ? daysIn(food, r.from, r.to) : null })
  }
  const aiAnalyze = async () => {
    if (!hasAIKey()) return
    setAi({ busy: true })
    try {
      const d = reportData(S, { range, from: r.from, to: r.to })
      const facts = {
        period: r.from + ' ~ ' + r.to + ' (' + r.days + ' 天)',
        workouts: d.totals.workouts,
        perWeek: d.perWeek,
        activeDays: d.totals.days,
        restDays: d.streak.restDays,
        workSets: d.totals.sets,
        totalVolume: d.totals.volume + ' ' + (S.unit || 'kg'),
        newBests: d.totals.prs,
        bodyweightChange: d.totals.bwChange,
        prevPeriod: { workouts: d.prev.workouts, workSets: d.prev.sets, totalVolume: d.prev.volume },
        topMuscles: d.muscles.worked.slice(0, 8),
        undertrainedMuscles: d.muscles.missed.slice(0, 8),
        lifts: d.lifts.map(l => ({ id: l.id, sessions: l.points.length, bestEst1RM: l.best?.y ?? null, change: l.change })),
        longestWeekStreak: d.streak.longestWeeks,
      }
      const out = await callKimiJSON(AI_SYSTEM, facts)
      setAi({
        busy: false,
        summary: String(out.summary || '').slice(0, 800),
        highlights: Array.isArray(out.highlights) ? out.highlights.map(x => String(x).slice(0, 300)).filter(Boolean).slice(0, 6) : [],
        suggestions: Array.isArray(out.suggestions) ? out.suggestions.map(x => String(x).slice(0, 300)).filter(Boolean).slice(0, 6) : [],
      })
    } catch (e) {
      const m = e?.message || ''
      setAi({ busy: false, error: m === 'NO_KEY' ? t('Set your Kimi API key in Settings → Kimi AI first.')
        : m === 'NETWORK' ? t('Could not reach Kimi. Check your connection and API endpoint.')
          : m.startsWith('API_') ? t('Kimi error: {0}', m.slice(4))
            : t('Could not analyze this report. Please try again.') })
    }
  }
  return <>
    <h3>{t('Performance report')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>
      {t('Your training on paper: totals, charts, new bests and every set. Frame it, print it or send it to your coach.')}
    </div>
    <Segmented value={range} onChange={v => { setRange(v); setAi(null) }} options={[
      { value: '7d', label: t('7 days') },
      { value: '4w', label: t('4 weeks') },
      { value: '3m', label: t('3 months') },
      { value: 'custom', label: t('Custom') },
    ]} />
    {range === 'custom' && <div style={{ marginTop: 10 }}>
      <Row icon="calendar" title={t('From')}>
        <DateField compact value={from} max={to || today} onChange={v => { setFrom(v); setAi(null) }} label={t('From')} /></Row>
      <Row icon="calendar" title={t('To')}>
        <DateField compact value={to} min={from} max={today} onChange={v => { setTo(v); setAi(null) }} label={t('To')} /></Row>
    </div>}
    <div className="small dim" style={{ margin: '10px 2px 14px' }} data-report-summary>
      {(r.from === r.to ? fmtDate(r.from, true, true) : fmtDate(r.from, false, true) + ' – ' + fmtDate(r.to, false, true)) + ' · ' + tn('{0} workout', '{0} workouts', count)}
      {withFood && <><br />{t('With your nutrition from openNutrition.')}</>}
    </div>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <Button variant="primary" icon="note" onClick={make}>{t('Create PDF')}</Button>
      {hasAIKey() && <Button icon="sparkles" disabled={ai?.busy || !count} onClick={aiAnalyze}>
        {ai?.busy ? t('Analyzing…') : t('AI analysis')}
      </Button>}
    </div>
    {!hasAIKey() && <div className="small muted" style={{ marginTop: 10 }}>
      {t('Set your Kimi API key in Settings → Kimi AI to enable AI analysis and all AI features.')}{' '}
      <button type="button" className="chip" onClick={() => { close(); nav('/settings/kimi') }}>{t('Kimi AI setup')}</button>
    </div>}
    {ai?.busy && <div className="nut-note" style={{ marginTop: 12 }}>{t('Kimi is analyzing your training…')}</div>}
    {ai?.error && <div className="small" style={{ color: 'var(--red)', marginTop: 10 }}>{ai.error}</div>}
    {ai && !ai.busy && !ai.error && <div style={{ marginTop: 14 }}>
      {ai.summary && <div className="nut-note"><b>{t('AI analysis')}:</b> {ai.summary}</div>}
      {!!ai.highlights.length && <div className="nut-note">
        <b>{t('AI highlights')}</b>
        <ul style={{ margin: '6px 0 0', paddingInlineStart: 18 }}>{ai.highlights.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </div>}
      {!!ai.suggestions.length && <div className="nut-note">
        <b>{t('Suggestions')}</b>
        <ul style={{ margin: '6px 0 0', paddingInlineStart: 18 }}>{ai.suggestions.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </div>}
    </div>}
  </>
}

export const reportSheet = () => useUI.getState().openSheet(close => <ReportSheet close={close} />)
