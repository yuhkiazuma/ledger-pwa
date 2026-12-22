// 計算ロジック。UI・DB に依存しない純粋関数。
// 式は既存の表計算の式に合わせる。

export interface RatePlan {
  id: number
  label: string
  rate_a: number
  divisor: number
  rate_b: number
}

export interface TradeInput {
  amount: number // 優待価値（円・100株あたり）
  unit_price: number // 単価
  qty: number
  start_date: string | null // YYYY-MM-DD
  end_date: string | null
}

export interface TradeCalc {
  from_date: string | null // 起点日
  to_date: string | null // 終点日
  days: number | null // 経過日数
  fee_a: number | null
  fee_b: number | null
  cost: number | null
  profit: number | null
  profit_rate: number | null // 利益額 <= 0 のとき null（Excel の NA 相当）
}

const DAY_MS = 86_400_000

// 日付はすべて UTC 0:00 に正規化して扱う（タイムゾーン差を避ける）。
export function parseISO(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) throw new Error(`invalid date: ${s}`)
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)
}

export function formatISO(t: number): string {
  return new Date(t).toISOString().slice(0, 10)
}

export function isBusinessDay(t: number, holidays: ReadonlySet<string>): boolean {
  const dow = new Date(t).getUTCDay()
  if (dow === 0 || dow === 6) return false
  return !holidays.has(formatISO(t))
}

// Excel の WORKDAY(start, n, holidays) 相当（n >= 0）。start 自体は数えない。
export function workday(start: string, n: number, holidays: ReadonlySet<string>): string {
  let t = parseISO(start)
  let left = n
  while (left > 0) {
    t += DAY_MS
    if (isBusinessDay(t, holidays)) left--
  }
  return formatISO(t)
}

// 基準日の n 営業日前
export function businessDaysBefore(date: string, n: number, holidays: ReadonlySet<string>): string {
  let t = parseISO(date)
  let left = n
  while (left > 0) {
    t -= DAY_MS
    if (isBusinessDay(t, holidays)) left--
  }
  return formatISO(t)
}

export function diffDays(from: string, to: string): number {
  return Math.round((parseISO(to) - parseISO(from)) / DAY_MS)
}

// 優待価値は100株あたり。保有株数に比例させる
export const benefitOf = (t: { amount: number; qty: number }) => (t.amount * t.qty) / 100

export function calcTrade(
  t: TradeInput,
  plan: RatePlan | null,
  holidays: ReadonlySet<string>,
): TradeCalc {
  const empty: TradeCalc = {
    from_date: null, to_date: null, days: null,
    fee_a: null, fee_b: null, cost: null, profit: null, profit_rate: null,
  }
  if (!t.start_date || !t.end_date || !plan) return empty
  const from_date = workday(t.start_date, 2, holidays)
  const to_date = workday(t.end_date, 2, holidays)
  const days = diffDays(from_date, to_date) + 1
  const principal = t.unit_price * t.qty
  const fee_a = ((principal * days) / 365) * (plan.rate_a / plan.divisor)
  // 率B（制度信用の買付金利・年率）: 買付日に現引きするため1日分のみ
  const fee_b = (principal / 365) * plan.rate_b
  const cost = fee_a + fee_b
  const benefit = benefitOf(t)
  const profit = benefit - cost
  const profit_rate = profit > 0 && benefit > 0 ? profit / benefit : null
  return { from_date, to_date, days, fee_a, fee_b, cost, profit, profit_rate }
}

export interface SummaryRow {
  key: string
  count: number
  amt: number
  fee: number
  profit: number
  rate: number | null // 利益効率 = 実利益 / 金額
}

export function summarize(rows: Array<{ key: string; amt: number; calc: TradeCalc }>): SummaryRow[] {
  const map = new Map<string, SummaryRow>()
  for (const r of rows) {
    if (r.calc.cost === null) continue
    const s = map.get(r.key) ?? { key: r.key, count: 0, amt: 0, fee: 0, profit: 0, rate: null }
    s.count++
    s.amt += r.amt
    s.fee += r.calc.cost
    s.profit += r.calc.profit ?? 0
    map.set(r.key, s)
  }
  for (const s of map.values()) s.rate = s.profit > 0 && s.amt > 0 ? s.profit / s.amt : null
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key))
}

export interface DatedPlan {
  id: number
  group_id: number | null
  valid_from: string | null
  valid_to: string | null
}

// 区分と開始日から適用すべき料率セットを選ぶ。期間が合うもののうち valid_from が新しいものを優先。
export function pickPlan<T extends DatedPlan>(plans: T[], groupId: number | null, onDate: string | null): T | null {
  if (!groupId || !onDate) return null
  const ok = plans
    .filter((p) => p.group_id === groupId)
    .filter((p) => (!p.valid_from || p.valid_from <= onDate) && (!p.valid_to || onDate <= p.valid_to))
    .sort((a, b) => (b.valid_from ?? '').localeCompare(a.valid_from ?? ''))
  return ok[0] ?? null
}

export const nextBusinessDay = (date: string, holidays: ReadonlySet<string>) => workday(date, 1, holidays)

export interface PresetGroup {
  id: number
  name: string
  set_ids?: number[]
}
export interface PresetSet {
  id: number
  label: string
  short?: string
  archived?: boolean
}
export interface Preset {
  key: string
  group_id: number | null
  rate_set_id: number
  label: string
}

// 入力画面の「ワンタップ選択肢」。区分 × 料率セットの組み合わせ（1つの区分に複数の料率があるときだけ料率名を付ける）。
export function buildPresets(groups: PresetGroup[], sets: PresetSet[]): Preset[] {
  const active = sets.filter((x) => !x.archived)
  if (groups.length === 0) return active.map((x) => ({ key: `0:${x.id}`, group_id: null, rate_set_id: x.id, label: x.label }))
  const out: Preset[] = []
  for (const g of groups) {
    const ids = (g.set_ids ?? active.map((x) => x.id)).filter((id) => active.some((x) => x.id === id))
    for (const id of ids) {
      const st = active.find((x) => x.id === id)!
      out.push({ key: `${g.id}:${id}`, group_id: g.id, rate_set_id: id, label: ids.length > 1 ? `${g.name} ${st.short ?? st.label}` : g.name })
    }
  }
  return out
}

// 年度: 10月始まり・9月終わり。年度名は開始年（2025年度 = 2025/10〜2026/9）。
export const FY_MONTHS = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9]
export const fiscalYear = (year: number, month: number) => (month >= 10 ? year : year - 1)
export const fyLabel = (fy: number) => `${fy}年度（${fy}/10〜${fy + 1}/9）`

// 取引が属する年月（開始日の年月。開始日が空の取引だけ対象年月を使う）
export function tradeYM(t: { target_year: number | null; target_month: number | null; start_date: string | null }): [number, number] | null {
  if (t.start_date) return [+t.start_date.slice(0, 4), +t.start_date.slice(5, 7)]
  if (t.target_year && t.target_month) return [t.target_year, t.target_month]
  return null
}
export function tradeFY(t: Parameters<typeof tradeYM>[0]): number | null {
  const ym = tradeYM(t)
  return ym ? fiscalYear(ym[0], ym[1]) : null
}

// 名称のあいうえお順。読み(kana)があればそれ、なければ名称で並べる。ひらがな・カタカナは同じ扱い。
const collator = new Intl.Collator('ja')
export const sortKey = (t: { name: string; kana?: string | null }) => t.kana || t.name
export const compareByName = (a: { name: string; kana?: string | null }, b: { name: string; kana?: string | null }) => collator.compare(sortKey(a), sortKey(b))
// 読みの入力が要る名称か（かな以外の文字を含む）
export const needsReading = (name: string) => /[^\u3040-\u30ff\u30fc・＆&\s]/.test(name)

// 名義（グループの attr）。2つ以上あるときだけ、入力画面の先頭で選ばせ、表示にも名義を付ける。
export const ownersOf = (groups: Array<{ attr: string | null }>) => [...new Set(groups.map((g) => g.attr).filter((x): x is string => !!x))]
export const groupLabel = (g: { name: string; attr: string | null }, multiOwner: boolean) => (multiOwner && g.attr ? `${g.attr} ${g.name}` : g.name)

// カタカナ→ひらがな（検索用の正規化）
export const toHira = (x: string) => x.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).toLowerCase()

// 名称の候補: 入力が名称または読みに含まれるものを、あいうえお順で返す（入力と完全一致するものは除く）
export function suggestNames(items: Array<{ name: string; kana?: string | null }>, q: string, limit = 8): string[] {
  const k = toHira(q.trim())
  if (!k) return []
  const best = new Map<string, { name: string; kana?: string | null }>()
  for (const t of items) if (!best.has(t.name) || (t.kana && !best.get(t.name)!.kana)) best.set(t.name, t)
  const keys = (t: { name: string; kana?: string | null }) => [toHira(t.name), t.kana ? toHira(t.kana) : '']
  const hits = [...best.values()].filter((t) => t.name !== q.trim() && keys(t).some((x) => x.includes(k)))
  // 先頭一致を先に、残りは部分一致。それぞれあいうえお順
  const prefix = hits.filter((t) => keys(t).some((x) => x.startsWith(k))).sort(compareByName)
  const rest = hits.filter((t) => !prefix.includes(t)).sort(compareByName)
  return [...prefix, ...rest].slice(0, limit).map((t) => t.name)
}
