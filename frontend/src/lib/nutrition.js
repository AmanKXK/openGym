// Nutrition / calorie tracking + Kimi vision meal logging.
//
// Food data lives under its own localStorage key (`gym_nutrition_v1`) rather than inside the
// synced profile state (`gym_state_v1`) — a fast-changing food log has no business in a synced
// JSON document with revision stamps and field-level merge. The AI credential is NOT here:
// it lives in the single global config (`lib/ai.js`, `gym_ai_v1`) shared by every AI feature.
//
// Data shape: { goal: number|null, meals: [ { id, d, name, kcal, carbs, protein, fat,
//   comment, advice, photo } ] }
import { todayISO, uid } from './format.ts'
import { loadAI, saveAI, callKimi } from './ai.js'

export const NUTRITION_KEY = 'gym_nutrition_v1'

// One-time migration: the earliest build kept the key inside the nutrition record. Move it to
// the global config so nobody loses a key they already entered, then forget it from here.
function migrateLegacyKey(n) {
  const legacy = n && n.kimi && typeof n.kimi.apiKey === 'string' ? n.kimi.apiKey.trim() : ''
  if (legacy && !loadAI().apiKey) saveAI({
    apiKey: legacy,
    ...(n.kimi.model ? { model: n.kimi.model } : {}),
    ...(n.kimi.baseUrl ? { baseUrl: n.kimi.baseUrl } : {}),
  })
}

const empty = () => ({ goal: null, meals: [] })

export function loadNutrition() {
  try {
    const raw = localStorage.getItem(NUTRITION_KEY)
    if (!raw) return empty()
    const parsed = JSON.parse(raw)
    const n = {
      goal: Number.isFinite(parsed.goal) && parsed.goal > 0 ? parsed.goal : null,
      meals: Array.isArray(parsed.meals) ? parsed.meals : [],
    }
    migrateLegacyKey(parsed)
    return n
  } catch { return empty() }
}

export function saveNutrition(n) {
  try { localStorage.setItem(NUTRITION_KEY, JSON.stringify({ goal: n.goal, meals: n.meals })) } catch { /* quota / private mode */ }
}

export const mealsOn = (n, d) => (n.meals || []).filter(m => m.d === d)

export function totalsOn(n, d) {
  return mealsOn(n, d).reduce((a, m) => {
    a.kcal += Number(m.kcal) || 0
    a.carbs += Number(m.carbs) || 0
    a.protein += Number(m.protein) || 0
    a.fat += Number(m.fat) || 0
    return a
  }, { kcal: 0, carbs: 0, protein: 0, fat: 0 })
}

export function setGoal(n, kcal) {
  const goal = Number(kcal)
  const next = { ...n, goal: Number.isFinite(goal) && goal > 0 ? Math.round(goal) : null }
  saveNutrition(next)
  return next
}

export function addMeal(n, meal) {
  const row = {
    id: meal.id || uid(),
    d: meal.d || todayISO(),
    name: String(meal.name || 'Meal').slice(0, 120),
    kcal: clamp(meal.kcal, 0, 10000),
    carbs: clamp(meal.carbs, 0, 2000),
    protein: clamp(meal.protein, 0, 2000),
    fat: clamp(meal.fat, 0, 2000),
    comment: String(meal.comment || '').slice(0, 600),
    advice: String(meal.advice || '').slice(0, 600),
    photo: meal.photo || '',
    at: Date.now(),
  }
  const next = { ...n, meals: [row, ...(n.meals || [])] }
  saveNutrition(next)
  return next
}

export function removeMeal(n, id) {
  const next = { ...n, meals: (n.meals || []).filter(m => m.id !== id) }
  saveNutrition(next)
  return next
}

const clamp = (v, lo, hi) => {
  const x = Math.round(Number(v) || 0)
  return Math.min(hi, Math.max(lo, x))
}

// Downscale an image file to a JPEG data URL so the request stays small (Kimi recommends ≤ 4k,
// and smaller means faster + cheaper). Returns { dataUrl, mime }.
export function shrinkImage(file, maxDim = 1024, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read this image.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Could not decode this image.'))
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = h
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, w, h)
        resolve({ dataUrl: canvas.toDataURL('image/jpeg', quality), mime: 'image/jpeg' })
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

const SYSTEM_PROMPT = `你是一位专业、友善的营养师，擅长从餐饮照片估算营养。
请只输出一个合法 JSON 对象，不要任何解释文字或代码块标记，字段如下：
{
  "name": "简短的餐食名称（中文，不超过20字）",
  "kcal": 整数，总热量（千卡）,
  "carbs": 整数，碳水化合物（克）,
  "protein": 整数，蛋白质（克）,
  "fat": 整数，脂肪（克）,
  "comment": "对这一餐营养结构的简短点评（中文，1-2句，客观，不制造焦虑）",
  "advice": "一条具体可执行的改进或搭配建议（中文，1-2句）"
}
估算原则：
- 结合常见中餐/西餐份量与可见食材估算，若无法判断份量按常规份量估计。
- kcal 大致符合 碳水×4 + 蛋白质×4 + 脂肪×9，允许合理误差。
- 如果照片里不是食物，name 写"未能识别食物"，其余数值填 0，并说明情况。
- 语气轻松、鼓励为主，避免绝对化或医疗建议。`

const parseMeal = text => {
  let parsed
  try {
    parsed = JSON.parse(text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim())
  } catch { throw new Error('BAD_JSON') }
  return {
    name: String(parsed.name || 'Meal').slice(0, 120),
    kcal: clamp(parsed.kcal, 0, 10000),
    carbs: clamp(parsed.carbs, 0, 2000),
    protein: clamp(parsed.protein, 0, 2000),
    fat: clamp(parsed.fat, 0, 2000),
    comment: String(parsed.comment || '').slice(0, 600),
    advice: String(parsed.advice || '').slice(0, 600),
  }
}

/** Calls Kimi via the shared global config with a base64 image and asks for structured nutrition JSON. */
export async function analyzeMealImage(dataUrl, _unused) {
  const text = await callKimi([
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: [
      { type: 'image_url', image_url: { url: dataUrl } },
      { type: 'text', text: '请识别这张餐饮照片，估算这一餐的热量与三大营养素，并给出简短点评和建议。' },
    ] },
  ])
  return parseMeal(text)
}

/** Calls Kimi with a text description of a meal and asks for structured nutrition JSON. */
export async function analyzeMealText(description) {
  const text = await callKimi([
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: '请根据以下文字描述估算这一餐的热量、三大营养素，并给出简短点评和建议：\n' + String(description || '').slice(0, 1000) },
  ])
  return parseMeal(text)
}
