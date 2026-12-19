import { useMemo } from 'react'
import type { Group, Trade } from '../api'
import { summarize, type TradeCalc } from '../lib/calc'
import { pct, yen } from '../App'

// 集計キーは対象年月（target_year/target_month）。
export function Profit({ rows, year, groups }: { rows: Array<{ t: Trade; c: TradeCalc; group_id: number | null }>; year: number; groups: Group[] }) {
  const monthly = useMemo(() => {
    const s = summarize(
      rows.filter(({ t }) => t.target_year === year && t.target_month).map(({ t, c }) => ({
        key: String(t.target_month).padStart(2, '0'), amt: t.amount, calc: c,
      })),
    )
    return Array.from({ length: 12 }, (_, i) => s.find((x) => +x.key === i + 1) ?? { key: String(i + 1), count: 0, amt: 0, fee: 0, profit: 0, rate: null })
  }, [rows, year])
  const total = useMemo(() => {
    const t = monthly.reduce((a, m) => ({ count: a.count + m.count, amt: a.amt + m.amt, fee: a.fee + m.fee, profit: a.profit + m.profit }), { count: 0, amt: 0, fee: 0, profit: 0 })
    return { ...t, rate: t.profit > 0 && t.amt > 0 ? t.profit / t.amt : null }
  }, [monthly])
  const byGroup = useMemo(() => {
    const name = (id: number | null) => groups.find((a) => a.id === id)?.name ?? '区分未設定'
    return summarize(
      rows.filter(({ t }) => t.target_year === year).map(({ t, c, group_id }) => ({ key: name(group_id), amt: t.amount, calc: c })),
    )
  }, [rows, year, groups])
  const byAttr = useMemo(() => {
    const attr = (id: number | null) => groups.find((a) => a.id === id)?.attr || '属性未設定'
    return summarize(
      rows.filter(({ t }) => t.target_year === year).map(({ t, c, group_id }) => ({ key: attr(group_id), amt: t.amount, calc: c })),
    )
  }, [rows, year, groups])
  const max = Math.max(1, ...monthly.map((m) => m.profit))
  const unassigned = rows.filter(({ t, c }) => t.target_year === year && c.cost === null).length

  return (
    <>
      <h2>{year}年 利益表（対象年月ベース）</h2>
      {unassigned > 0 && <div className="warn">日付または料率セットが未入力の {unassigned} 件は集計に含まれていません。</div>}
      <div className="card">
        <svg viewBox="0 0 240 70" width="100%" role="img" aria-label="月別実利益">
          {monthly.map((m, i) => {
            const h = (m.profit / max) * 52
            return (
              <g key={i}>
                <rect x={i * 20 + 3} y={58 - h} width={14} height={h} fill="#1f6f5c" rx={2} />
                <text x={i * 20 + 10} y={68} fontSize={7} textAnchor="middle" fill="#6b746f">{i + 1}</text>
              </g>
            )
          })}
        </svg>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>月</th><th>件</th><th>金額</th><th>コスト</th><th>実利益</th><th>効率</th></tr></thead>
          <tbody>
            {monthly.map((m, i) => (
              <tr key={i}><td>{i + 1}月</td><td className="num">{m.count}</td><td className="num">{yen(m.amt)}</td><td className="num">{yen(m.fee)}</td><td className="num">{yen(m.profit)}</td><td className="num">{pct(m.rate)}</td></tr>
            ))}
            <tr style={{ fontWeight: 700 }}><td>年計</td><td className="num">{total.count}</td><td className="num">{yen(total.amt)}</td><td className="num">{yen(total.fee)}</td><td className="num">{yen(total.profit)}</td><td className="num">{pct(total.rate)}</td></tr>
          </tbody>
        </table>
      </div>
      <h2>属性別（{year}年）</h2>
      <div className="card">
        <table>
          <thead><tr><th>属性</th><th>件</th><th>金額</th><th>コスト</th><th>実利益</th><th>効率</th></tr></thead>
          <tbody>
            {byAttr.map((m) => (
              <tr key={m.key}><td>{m.key}</td><td className="num">{m.count}</td><td className="num">{yen(m.amt)}</td><td className="num">{yen(m.fee)}</td><td className="num">{yen(m.profit)}</td><td className="num">{pct(m.rate)}</td></tr>
            ))}
            {byAttr.length === 0 && <tr><td colSpan={6} className="mut">データなし</td></tr>}
          </tbody>
        </table>
      </div>
      <h2>区分別（{year}年）</h2>
      <div className="card">
        <table>
          <thead><tr><th>区分</th><th>件</th><th>金額</th><th>コスト</th><th>実利益</th><th>効率</th></tr></thead>
          <tbody>
            {byGroup.map((m) => (
              <tr key={m.key}><td>{m.key}</td><td className="num">{m.count}</td><td className="num">{yen(m.amt)}</td><td className="num">{yen(m.fee)}</td><td className="num">{yen(m.profit)}</td><td className="num">{pct(m.rate)}</td></tr>
            ))}
            {byGroup.length === 0 && <tr><td colSpan={6} className="mut">データなし</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
