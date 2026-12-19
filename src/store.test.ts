import { beforeEach, describe, expect, it, vi } from 'vitest'

// 偽の GitHub Contents API（sha 検証つき）
function installFakeGitHub(initial: string | null, repoVisible = true) {
  let text = initial
  let sha = initial ? 'sha0' : null
  let n = 0
  const ls = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => ls.set(k, v), removeItem: (k: string) => ls.delete(k) })
  vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
    const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    if (!init?.method || init.method === 'GET') {
      if (!String(_u).includes('/contents/')) return res(repoVisible ? 200 : 404, {})
      if (text === null) return res(404, {})
      return res(200, { sha, content: Buffer.from(text, 'utf8').toString('base64'), encoding: 'base64' })
    }
    const b = JSON.parse(init.body as string) as { content: string; sha?: string }
    if ((b.sha ?? null) !== sha) return res(409, {})
    text = Buffer.from(b.content, 'base64').toString('utf8')
    sha = `sha${++n}`
    return res(200, { content: { sha } })
  }))
  return { getText: () => text, bump: () => { sha = 'external' } }
}

beforeEach(() => { vi.resetModules() })

async function boot(initial: string | null, repoVisible = true) {
  const gh = installFakeGitHub(initial, repoVisible)
  const { setConfig } = await import('./github')
  setConfig({ token: 't', repo: 'o/r', path: 'store/store.json' })
  const { api } = await import('./api')
  return { gh, api }
}

describe('GitHub store', () => {
  it('初回は休業日入りの空ストアを作る', async () => {
    const { gh, api } = await boot(null)
    expect((await api.holidays()).length).toBeGreaterThan(50)
    expect(JSON.parse(gh.getText()!).version).toBe(1)
  })
  it('区分・セット・取引を保存し、日本語も往復できる', async () => {
    const { gh, api } = await boot(null)
    await api.saveGroup({ name: 'Y A', provider: 'B社', attr: 'Y' })
    await api.savePlan({ label: '標準A', rate_a: 0.039, divisor: 1, rate_b: 0, group_id: 1 })
    await api.saveTrade({ name: 'テスト項目', target_year: 2025, target_month: 11, kind: 'クーポン', amount: 2000, unit_price: 1920, qty: 100, start_date: '2024-11-11', end_date: '2024-11-19', rate_set_id: 1, group_id: 1, checked: 0, code: null, note: null })
    const saved = JSON.parse(gh.getText()!)
    expect(saved.trades[0].name).toBe('テスト項目')
    expect((await api.trades(2025)).length).toBe(1)
    expect((await api.trades(2030)).length).toBe(0)
  })
  it('リポジトリが見えない（権限不足）場合は認証エラーで止まり、ファイルを作らない', async () => {
    const { gh, api } = await boot(null, false)
    await expect(api.groups()).rejects.toThrow('アクセスできません')
    expect(gh.getText()).toBeNull()
  })
  it('料率を変更しても過去の取引は旧料率のまま（旧料率に退避して付け替え）', async () => {
    const { gh, api } = await boot(null)
    await api.savePlan({ label: 'R', short: 'R', rate_a: 0.039, divisor: 1, rate_b: 0 })
    await api.saveTrade({ name: 'x', amount: 100, unit_price: 100, qty: 100, start_date: '2025-01-06', end_date: '2025-01-07', rate_set_id: 1, group_id: null, checked: 0, code: null, note: null, target_year: null, target_month: null, kind: null })
    await api.savePlan({ id: 1, label: 'R', short: 'R', rate_a: 0.05, divisor: 1, rate_b: 0 })
    const s = JSON.parse(gh.getText()!)
    expect(s.rate_sets).toHaveLength(2)
    const active = s.rate_sets.find((r: { id: number }) => r.id === 1)
    const kept = s.rate_sets.find((r: { id: number }) => r.id === 2)
    expect(active.rate_a).toBe(0.05)
    expect(kept).toMatchObject({ rate_a: 0.039, archived: true })
    expect(s.trades[0].rate_set_id).toBe(2)
  })
  it('使用中の区分・セットは削除できない', async () => {
    const { api } = await boot(null)
    await api.saveGroup({ name: 'A' })
    await api.saveTrade({ name: 'x', group_id: 1, amount: 1, unit_price: 1, qty: 1, start_date: null, end_date: null, rate_set_id: null, checked: 0, code: null, note: null, target_year: null, target_month: null, kind: null })
    await expect(api.deleteGroup(1)).rejects.toThrow('使用中')
  })
  it('他端末で更新済みなら衝突として再読込する', async () => {
    const { gh, api } = await boot(null)
    await api.saveGroup({ name: 'A' })
    gh.bump()
    await expect(api.saveGroup({ name: 'B' })).rejects.toThrow('再読込')
  })
})
