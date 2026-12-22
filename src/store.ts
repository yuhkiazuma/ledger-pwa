import { HOLIDAY_SEED } from './lib/holidays-seed'
import { AuthError, ConflictError, getConfig, ghGet, ghPut, type GhConfig } from './github'
import type { Group, Holiday, Plan, Trade } from './api'

export interface StoreData {
  version: 1
  groups: Group[]
  rate_sets: Plan[]
  holidays: Holiday[]
  trades: Trade[]
  amt_unit?: 100 // 優待価値の基準株数（未設定は旧形式＝取引全体の額）
}

export const emptyStore = (): StoreData => ({
  version: 1,
  groups: [],
  rate_sets: [],
  holidays: HOLIDAY_SEED.map(([date, name]) => ({ date, name })),
  trades: [],
  amt_unit: 100,
})

let cache: { data: StoreData; sha: string | null } | null = null
let loading: Promise<void> | null = null
let queue: Promise<unknown> = Promise.resolve()

function cfg(): GhConfig {
  const c = getConfig()
  if (!c) throw new AuthError('GitHub 設定がありません')
  return c
}

async function fetchRemote() {
  const c = cfg()
  const f = await ghGet(c)
  if (!f) {
    // 初回: 空のストアを作成
    const data = emptyStore()
    const sha = await ghPut(c, JSON.stringify(data, null, 1) + '\n', null, 'init store')
    cache = { data, sha }
    return
  }
  const data = JSON.parse(f.text) as StoreData
  if (data.version !== 1) throw new Error(`未対応のデータ形式: ${String(data.version)}`)
  // 取り込み時の不正値（文字列以外の kind など）を読み込み時に無害化する
  for (const t of data.trades ?? []) {
    if (typeof t.kind !== 'string') t.kind = null
    else t.kind = t.kind.trim() || null
  }
  // 旧形式（優待価値＝取引全体の額）→ 100株あたりへ一度だけ換算（過去の利益は変わらない）
  if (data.amt_unit !== 100) {
    for (const t of data.trades ?? []) if (t.qty > 0) t.amount = Math.round((t.amount * 10000) / t.qty) / 100
    data.amt_unit = 100
  }
  cache = { data, sha: f.sha }
}

export async function load(force = false): Promise<StoreData> {
  if (force) cache = null
  if (!cache) {
    loading ??= fetchRemote().finally(() => { loading = null })
    await loading
  }
  return cache!.data
}

export function dropCache() {
  cache = null
}

// 変更は直列化し、sha 付きで保存。衝突時は再読込して通知する。
export function mutate<T>(message: string, fn: (d: StoreData) => T): Promise<T> {
  const run = async (): Promise<T> => {
    await load()
    const next = structuredClone(cache!.data)
    const result = fn(next)
    try {
      const sha = await ghPut(cfg(), JSON.stringify(next, null, 1) + '\n', cache!.sha, message)
      cache = { data: next, sha }
    } catch (e) {
      if (e instanceof ConflictError) {
        cache = null
        await load()
        throw new Error('他の端末で更新されていたため再読込しました。もう一度操作してください')
      }
      throw e
    }
    return result
  }
  const p = queue.then(run, run)
  queue = p.catch(() => undefined)
  return p
}

export const nextId = (rows: Array<{ id: number }>) => rows.reduce((m, r) => Math.max(m, r.id), 0) + 1
