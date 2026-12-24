// Body profile: the single place for height / weight / waist and derived body metrics.
// Stored in its own localStorage key (`gym_body_v1`) and shared with the daily nutrition card,
// so the daily calorie target updates live whenever the body data changes.
//
// Shape:
// {
//   height: number (cm), age: number, sex: 'male'|'female',
//   activity: 'sedentary'|'light'|'moderate'|'active'|'very',
//   aim: 'lose'|'maintain'|'gain',
//   entries: [ { d: 'YYYY-MM-DD', weight: kg, waist: cm, bodyFat?: %, chest?: cm, hips?: cm, arm?: cm } ]
// }
import { todayISO, uid } from './format.ts'

export const BODY_KEY = 'gym_body_v1'
export const BODY_EVENT = 'gym:body-changed'

const notify = () => { try { window.dispatchEvent(new Event(BODY_EVENT)) } catch { /* no window */ } }

export const ACTIVITY = {
  sedentary: { factor: 1.2 },
  light: { factor: 1.375 },
  moderate: { factor: 1.55 },
  active: { factor: 1.725 },
  very: { factor: 1.9 },
}

export const AIM = {
  lose: { delta: -400 },
  maintain: { delta: 0 },
  gain: { delta: 300 },
}

const empty = () => ({ height: null, age: null, sex: 'male', activity: 'moderate', aim: 'maintain', entries: [] })

export function loadBody() {
  try {
    const raw = localStorage.getItem(BODY_KEY)
    if (!raw) return empty()
    const p = JSON.parse(raw)
    return {
      height: num(p.height),
      age: num(p.age),
      sex: p.sex === 'female' ? 'female' : 'male',
      activity: ACTIVITY[p.activity] ? p.activity : 'moderate',
      aim: AIM[p.aim] ? p.aim : 'maintain',
      entries: Array.isArray(p.entries) ? p.entries.filter(e => e && e.d).map(e => ({
        d: String(e.d),
        weight: num(e.weight),
        waist: num(e.waist),
        bodyFat: num(e.bodyFat),
        chest: num(e.chest),
        hips: num(e.hips),
        arm: num(e.arm),
      })).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0) : [],
    }
  } catch { return empty() }
}

export function saveBody(p) {
  const next = {
    height: num(p.height), age: num(p.age),
    sex: p.sex === 'female' ? 'female' : 'male',
    activity: ACTIVITY[p.activity] ? p.activity : 'moderate',
    aim: AIM[p.aim] ? p.aim : 'maintain',
    entries: (p.entries || []).slice().sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0),
  }
  try { localStorage.setItem(BODY_KEY, JSON.stringify(next)) } catch { /* quota / private mode */ }
  notify()
  return next
}

export function saveProfileFields(p, patch) {
  return saveBody({ ...p, ...patch })
}

/** Add or replace the entry for a given day (one check-in per date). */
export function upsertEntry(p, entry) {
  const d = entry.d || todayISO()
  const row = {
    d,
    weight: num(entry.weight), waist: num(entry.waist), bodyFat: num(entry.bodyFat),
    chest: num(entry.chest), hips: num(entry.hips), arm: num(entry.arm),
  }
  const entries = (p.entries || []).filter(e => e.d !== d)
  return saveBody({ ...p, entries: [...entries, row] })
}

export function removeEntry(p, d) {
  return saveBody({ ...p, entries: (p.entries || []).filter(e => e.d !== d) })
}

export const latestEntry = p => {
  const withWeight = (p?.entries || []).filter(e => e.weight > 0)
  return withWeight.length ? withWeight[withWeight.length - 1] : null
}

function num(v) {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null
}
const round = n => Math.round(n)

/**
 * Derive body metrics from the profile. Returns null when the essential inputs (height, age,
 * weight) are missing. Derived metrics are estimates, not medical advice.
 *   bmi, bmr (Mifflin-St Jeor), tdee, autoGoal (daily kcal), bodyFat (De Rose estimate or logged),
 *   idealLow/idealHigh (BMI 18.5–24), whtr (waist-to-height), protein/carbs/fat (grams/day)
 */
export function deriveBody(p) {
  const h = Number(p?.height), age = Number(p?.age), last = latestEntry(p)
  const w = last?.weight
  if (!(h > 0) || !(age > 0) || !(w > 0)) return null
  const sex = p.sex === 'female' ? 'female' : 'male'
  const bmi = w / Math.pow(h / 100, 2)
  const bmr = 10 * w + 6.25 * h - 5 * age + (sex === 'male' ? 5 : -161)
  const factor = (ACTIVITY[p.activity] || ACTIVITY.moderate).factor
  const tdee = bmr * factor
  const delta = (AIM[p.aim] || AIM.maintain).delta
  const floor = sex === 'male' ? 1500 : 1200
  const autoGoal = round(Math.max(floor, tdee + delta))
  // De Rose equation (BMI + age + sex); a logged body-fat reading always wins.
  const estFat = 1.20 * bmi + 0.23 * age - (sex === 'male' ? 16.2 : 5.4)
  const bodyFat = last.bodyFat > 0 ? last.bodyFat : Math.round(Math.min(60, Math.max(3, estFat)) * 10) / 10
  const idealLow = Math.round(18.5 * Math.pow(h / 100, 2) * 10) / 10
  const idealHigh = Math.round(24 * Math.pow(h / 100, 2) * 10) / 10
  const whtr = last.waist > 0 ? Math.round(last.waist / h * 100) / 100 : null
  const protein = round(w * (p.aim === 'gain' ? 2.0 : p.aim === 'lose' ? 1.8 : 1.6))
  const fat = round(w * 0.8)
  const carbs = Math.max(0, round((autoGoal - protein * 4 - fat * 9) / 4))
  return {
    bmi: Math.round(bmi * 10) / 10, bmr: round(bmr), tdee: round(tdee), autoGoal,
    bodyFat, idealLow, idealHigh, whtr, protein, fat, carbs,
    weight: w, height: h, waist: last.waist ?? null, sex, age,
  }
}

/** The live daily calorie goal for the nutrition card: derived from body data, or null. */
export const derivedGoal = p => deriveBody(p)?.autoGoal || null

export { uid }
