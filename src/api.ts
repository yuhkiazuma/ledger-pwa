import type { RatePlan } from './lib/calc'
import { dropCache, load, mutate, nextId } from './store'
export { AuthError } from './github'

export interface Trade {
  id: number
  code: string | null
  name: string
  target_year: number | null
  target_month: number | null
  kind: string | null
  amount: number
  unit_price: number
  qty: number
  start_date: string | null
  end_date: string | null
  rate_set_id: number | null
  checked: number
  note: string | null
  group_id: number | null
  kana?: string | null
}
export type TradeDraft = Omit<Trade, 'id'> & { id?: number }
export interface Plan extends RatePlan {
  short?: string
  archived?: boolean
  valid_from: string | null
  valid_to: string | null
  group_id: number | null
}
export interface Group {
  id: number
  name: string
  provider: string | null
  note: string | null
  attr: string | null
  set_ids?: number[]
}
export interface Holiday {
  date: string
  name: string
}

const num = (v: unknown, def = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : def)
const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

export const api = {
  refresh: async () => { dropCache(); await load(true) },
  trades: async (year?: number): Promise<Trade[]> => {
    const d = await load()
    const y = year ? String(year) : null
    return d.trades
      .filter((t) => !y || t.target_year === year || t.start_date?.slice(0, 4) === y || t.end_date?.slice(0, 4) === y)
      .sort((a, b) => (b.start_date ?? '9999').localeCompare(a.start_date ?? '9999') || b.id - a.id)
  },
  saveTrade: (t: TradeDraft) => {
    const name = str(t.name)
    if (!name) return Promise.reject(new Error('名称が必要です'))
    const v: Omit<Trade, 'id'> = {
      code: str(t.code), name, target_year: num(t.target_year, 0) || null, target_month: num(t.target_month, 0) || null,
      kind: str(t.kind), amount: Math.round(num(t.amount) * 100) / 100, unit_price: Math.round(num(t.unit_price)),
      qty: Math.round(num(t.qty)), start_date: date(t.start_date), end_date: date(t.end_date),
      rate_set_id: num(t.rate_set_id, 0) || null, checked: t.checked ? 1 : 0, note: str(t.note), group_id: num(t.group_id, 0) || null, kana: str(t.kana),
    }
    return mutate(`trade: ${name}`, (d) => {
      if (t.id) {
        const i = d.trades.findIndex((x) => x.id === t.id)
        if (i < 0) throw new Error('取引が見つかりません')
        d.trades[i] = { id: t.id, ...v }
      } else d.trades.push({ id: nextId(d.trades), ...v })
    })
  },
  setChecked: (id: number, checked: boolean) =>
    mutate('trade: checked', (d) => {
      const t = d.trades.find((x) => x.id === id)
      if (t) t.checked = checked ? 1 : 0
    }),
  deleteTrade: (id: number) => mutate('trade: delete', (d) => { d.trades = d.trades.filter((x) => x.id !== id) }),

  plans: async (): Promise<Plan[]> => [...(await load()).rate_sets].sort((a, b) => a.id - b.id),
  // 料率を変更したとき、その料率セットを使った過去の取引は旧料率のまま残す（旧料率として複製・退避し、取引を付け替える）。
  savePlan: (p: Partial<Plan>) => {
    const label = str(p.label)
    const div = num(p.divisor, 1)
    if (!label || div <= 0) return Promise.reject(new Error('料率の入力が不正です'))
    const v = {
      label, rate_a: num(p.rate_a), divisor: div, rate_b: num(p.rate_b),
      valid_from: date(p.valid_from), valid_to: date(p.valid_to), group_id: num(p.group_id, 0) || null,
    }
    const extra = { short: str(p.short) ?? undefined, archived: p.archived ? true : undefined }
    return mutate(`rates: ${label}`, (d) => {
      if (!p.id) {
        d.rate_sets.push({ id: nextId(d.rate_sets), ...v, ...extra })
        return
      }
      const i = d.rate_sets.findIndex((x) => x.id === p.id)
      const old = d.rate_sets[i]
      if (!old) throw new Error('料率が見つかりません')
      const changed = old.rate_a !== v.rate_a || old.rate_b !== v.rate_b || old.divisor !== v.divisor
      if (changed && d.trades.some((t) => t.rate_set_id === old.id)) {
        const today = new Date().toISOString().slice(0, 10)
        const keep = { ...old, id: nextId(d.rate_sets), label: `${old.label}（〜${today}）`, archived: true, valid_to: today }
        d.rate_sets.push(keep)
        for (const t of d.trades) if (t.rate_set_id === old.id) t.rate_set_id = keep.id
      }
      d.rate_sets[i] = { ...old, ...v, ...extra, id: old.id }
    })
  },
  deletePlan: (id: number) =>
    mutate('plan: delete', (d) => {
      if (d.trades.some((t) => t.rate_set_id === id)) throw new Error('取引で使用中のため削除できません')
      d.rate_sets = d.rate_sets.filter((x) => x.id !== id)
    }),

  groups: async (): Promise<Group[]> => [...(await load()).groups].sort((a, b) => a.id - b.id),
  saveGroup: (a: Partial<Group>) => {
    const name = str(a.name)
    if (!name) return Promise.reject(new Error('区分名が必要です'))
    const v = { name, provider: str(a.provider), note: str(a.note), attr: str(a.attr), set_ids: Array.isArray(a.set_ids) ? a.set_ids : undefined }
    return mutate(`group: ${name}`, (d) => {
      if (a.id) {
        const i = d.groups.findIndex((x) => x.id === a.id)
        if (i < 0) throw new Error('区分が見つかりません')
        d.groups[i] = { ...d.groups[i]!, ...v, set_ids: v.set_ids ?? d.groups[i]!.set_ids, id: a.id }
      } else d.groups.push({ id: nextId(d.groups), ...v })
    })
  },
  deleteGroup: (id: number) =>
    mutate('group: delete', (d) => {
      if (d.trades.some((t) => t.group_id === id) || d.rate_sets.some((p) => p.group_id === id))
        throw new Error('取引または料率プランで使用中のため削除できません')
      d.groups = d.groups.filter((x) => x.id !== id)
    }),

  holidays: async (): Promise<Holiday[]> => [...(await load()).holidays].sort((a, b) => a.date.localeCompare(b.date)),
  addHoliday: (h: Holiday) => {
    const dt = date(h.date)
    if (!dt) return Promise.reject(new Error('日付が不正です'))
    return mutate('holiday: add', (d) => {
      d.holidays = [...d.holidays.filter((x) => x.date !== dt), { date: dt, name: str(h.name) ?? '休業日' }]
    })
  },
  deleteHoliday: (dt: string) => mutate('holiday: delete', (d) => { d.holidays = d.holidays.filter((x) => x.date !== dt) }),
}
