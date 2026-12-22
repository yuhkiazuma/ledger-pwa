import { describe, expect, it } from 'vitest'
import { HOLIDAY_SEED } from './holidays-seed'
import { benefitOf, suggestNames, groupLabel, ownersOf, compareByName, needsReading, fiscalYear, fyLabel, tradeFY, buildPresets, businessDaysBefore, calcTrade, nextBusinessDay, pickPlan, summarize, workday, type RatePlan } from './calc'

const hol = new Set(HOLIDAY_SEED.map(([d]) => d))
const stdA: RatePlan = { id: 1, label: '標準A', rate_a: 0.039, divisor: 1, rate_b: 0 }

describe('workday', () => {
  it('平日 +2 営業日', () => expect(workday('2024-11-11', 2, hol)).toBe('2024-11-13'))
  it('週末をまたぐ', () => expect(workday('2024-11-14', 2, hol)).toBe('2024-11-18'))
  it('祝日(文化の日振替 11/4)を飛ばす', () => expect(workday('2024-11-01', 2, hol)).toBe('2024-11-06'))
  it('年末年始休業を飛ばす', () => expect(workday('2025-12-30', 2, hol)).toBe('2026-01-06'))
})

describe('businessDaysBefore', () => {
  it('基準日の2営業日前', () => expect(businessDaysBefore('2025-03-31', 2, hol)).toBe('2025-03-27'))
})

describe('calcTrade（既存の表計算結果との照合）', () => {
  // 率A は既存の表計算のキャッシュ値（80.4821..）と一致。率B は年率×日数按分（表計算は1日分だった）
  // 例: 開始 2024-11-11, 終了 2024-11-19, 単価1920 × 100, 年率A 0.017, 年率B 0.025
  const plan: RatePlan = { id: 2, label: '標準B', rate_a: 0.017, divisor: 1, rate_b: 0.025 }
  const r = calcTrade(
    { amount: 2000, unit_price: 1920, qty: 100, start_date: '2024-11-11', end_date: '2024-11-19' },
    plan,
    hol,
  )
  it('日数', () => {
    expect(r.from_date).toBe('2024-11-13')
    expect(r.to_date).toBe('2024-11-21')
    expect(r.days).toBe(9)
  })
  it('率Aは既存値に一致、率Bは1日分（当日現引き）', () => {
    expect(r.fee_a).toBeCloseTo(80.48219178082192, 9)
    expect(r.fee_b).toBeCloseTo((1920 * 100 / 365) * 0.025, 9) // 13.150..
    expect(r.cost).toBeCloseTo(80.48219178082192 + 13.150684931506849, 9)
    expect(r.profit).toBeCloseTo(2000 - 80.48219178082192 - 13.150684931506849, 9)
  })
  it('除数 3', () => {
    const p: RatePlan = { ...stdA, divisor: 3 }
    const x = calcTrade(
      { amount: 1000, unit_price: 3025, qty: 100, start_date: '2025-12-26', end_date: '2025-12-30' },
      p, hol,
    )
    expect(x.fee_a).toBeCloseTo((3025 * 100 * x.days! / 365) * 0.039 / 3, 9)
  })
  it('利益<=0 は利益率 null', () => {
    const x = calcTrade(
      { amount: 10, unit_price: 5000, qty: 100, start_date: '2025-01-06', end_date: '2025-01-30' },
      stdA, hol,
    )
    expect(x.profit).toBeLessThan(0)
    expect(x.profit_rate).toBeNull()
  })
  it('日付未入力は全て null', () => {
    const x = calcTrade({ amount: 1, unit_price: 1, qty: 1, start_date: null, end_date: null }, stdA, hol)
    expect(x.cost).toBeNull()
  })
})

describe('summarize', () => {
  it('キー別に合算', () => {
    const c = (fee: number, profit: number) => ({ from_date: '', to_date: '', days: 1, fee_a: fee, fee_b: 0, cost: fee, profit, profit_rate: 0.9 })
    const s = summarize([
      { key: '2026-01', amt: 1000, calc: c(50, 950) },
      { key: '2026-01', amt: 2000, calc: c(100, 1900) },
    ])
    expect(s[0]).toMatchObject({ key: '2026-01', count: 2, amt: 3000, fee: 150, profit: 2850 })
    expect(s[0]!.rate).toBeCloseTo(0.95)
  })
})

describe('pickPlan', () => {
  const ps = [
    { id: 1, group_id: 1, valid_from: null, valid_to: '2025-03-31' },
    { id: 2, group_id: 1, valid_from: '2025-04-01', valid_to: null },
    { id: 3, group_id: 2, valid_from: null, valid_to: null },
  ]
  it('開始日に有効な改定後セット', () => expect(pickPlan(ps, 1, '2025-06-01')?.id).toBe(2))
  it('改定前', () => expect(pickPlan(ps, 1, '2025-03-31')?.id).toBe(1))
  it('別区分', () => expect(pickPlan(ps, 2, '2025-06-01')?.id).toBe(3))
  it('区分未指定は null', () => expect(pickPlan(ps, null, '2025-06-01')).toBeNull())
})

describe('nextBusinessDay / buildPresets', () => {
  it('金曜の翌営業日は月曜', () => expect(nextBusinessDay('2025-03-28', hol)).toBe('2025-03-31'))
  it('祝日をまたぐ', () => expect(nextBusinessDay('2025-05-02', hol)).toBe('2025-05-07'))
  const sets = [
    { id: 1, label: 'A 短期', short: '短期' },
    { id: 2, label: 'A 無期限', short: '無期限' },
    { id: 3, label: 'B', short: 'B' },
    { id: 9, label: '旧', archived: true },
  ]
  it('複数料率の区分だけ料率名を付け、旧料率は出さない', () => {
    const p = buildPresets([{ id: 1, name: 'Y A', set_ids: [1, 2] }, { id: 2, name: 'Y B', set_ids: [3, 9] }], sets)
    expect(p.map((x) => x.label)).toEqual(['Y A 短期', 'Y A 無期限', 'Y B'])
    expect(p[2]).toMatchObject({ group_id: 2, rate_set_id: 3 })
  })
  it('区分がなければ料率セットをそのまま出す', () => {
    expect(buildPresets([], sets).map((x) => x.label)).toEqual(['A 短期', 'A 無期限', 'B'])
  })
})

describe('年度（10月始まり）', () => {
  it('9月は前年開始の年度、10月から新年度', () => {
    expect(fiscalYear(2026, 9)).toBe(2025)
    expect(fiscalYear(2026, 10)).toBe(2026)
    expect(fiscalYear(2026, 1)).toBe(2025)
    expect(fiscalYear(2026, 12)).toBe(2026)
  })
  it('開始日で判定（対象年月が食い違っても開始日を優先）', () => {
    expect(tradeFY({ target_year: null, target_month: null, start_date: '2026-03-27' })).toBe(2025)
    expect(tradeFY({ target_year: 2026, target_month: 10, start_date: '2026-09-28' })).toBe(2025)
    expect(tradeFY({ target_year: 2025, target_month: 11, start_date: '2024-11-11' })).toBe(2024)
    expect(tradeFY({ target_year: 2025, target_month: 11, start_date: null })).toBe(2025)
    expect(tradeFY({ target_year: null, target_month: null, start_date: null })).toBeNull()
  })
  it('ラベル', () => expect(fyLabel(2025)).toBe('2025年度（2025/10〜2026/9）'))
})

describe('名称のあいうえお順', () => {
  const sort = (xs: Array<{ name: string; kana?: string }>) => [...xs].sort(compareByName).map((x) => x.name)
  it('読みがあれば読みで、かな同士はひらがな・カタカナを区別しない', () => {
    expect(sort([{ name: 'マクドナルド' }, { name: '片倉', kana: 'かたくら' }, { name: 'アスクル' }, { name: '近鉄百貨店', kana: 'きんてつひゃっかてん' }, { name: 'いよぎんHD' }]))
      .toEqual(['アスクル', 'いよぎんHD', '片倉', '近鉄百貨店', 'マクドナルド'])
  })
  it('濁点は第一段階で無視する辞書式の順序', () => {
    expect(sort([{ name: 'パンパシ' }, { name: 'ハンバーグ' }, { name: 'バナナ' }])).toEqual(['バナナ', 'ハンバーグ', 'パンパシ'])
  })
  it('読みが要る名称の判定', () => {
    expect(needsReading('片倉')).toBe(true)
    expect(needsReading('KPP')).toBe(true)
    expect(needsReading('マクドナルド')).toBe(false)
    expect(needsReading('セブン＆i')).toBe(true)
  })
})

describe('名義', () => {
  const gs = [{ name: '楽天', attr: 'Y' }, { name: '楽天', attr: 'E' }, { name: '日興', attr: 'Y' }, { name: 'x', attr: null }]
  it('名義の一覧は重複なし・未設定を除く', () => expect(ownersOf(gs)).toEqual(['Y', 'E']))
  it('名義が複数のときだけ表示に付ける', () => {
    expect(groupLabel(gs[1]!, true)).toBe('E 楽天')
    expect(groupLabel(gs[1]!, false)).toBe('楽天')
    expect(groupLabel(gs[3]!, true)).toBe('x')
  })
})

describe('名称の候補', () => {
  const h = [
    { name: 'マクドナルド' }, { name: '丸大食品', kana: 'まるだいしょくひん' }, { name: 'ヤマハ' }, { name: 'ヤマウラ' }, { name: '丸大食品', kana: 'まるだいしょくひん' }, { name: '片倉', kana: 'かたくら' },
  ]
  it('先頭一致を先に・ひらがなの読みで漢字の銘柄も出る・あいうえお順', () => expect(suggestNames(h, 'ま')).toEqual(['マクドナルド', '丸大食品', 'ヤマウラ', 'ヤマハ']))
  it('カタカナ入力でも、重複は1つにまとめる', () => expect(suggestNames(h, 'ヤマ')).toEqual(['ヤマウラ', 'ヤマハ']))
  it('完全一致は出さない・空入力は出さない', () => {
    expect(suggestNames(h, 'ヤマハ')).toEqual([])
    expect(suggestNames(h, '')).toEqual([])
  })
  it('名称そのもの（漢字）でも探せる', () => expect(suggestNames(h, '片')).toEqual(['片倉']))
})

describe('優待価値は100株あたり', () => {
  const hol = new Set<string>()
  it('200株なら優待価値は2倍、手数料も株数比例', () => {
    const t = { amount: 2000, unit_price: 1000, start_date: '2025-01-06', end_date: '2025-01-07' }
    const a = calcTrade({ ...t, qty: 100 }, stdA, hol)
    const b = calcTrade({ ...t, qty: 200 }, stdA, hol)
    expect(benefitOf({ amount: 2000, qty: 200 })).toBe(4000)
    expect(b.cost!).toBeCloseTo(a.cost! * 2, 9)
    expect(b.profit!).toBeCloseTo(a.profit! * 2, 9)
  })
})
