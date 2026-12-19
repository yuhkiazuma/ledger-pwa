import { useMemo, useState } from 'react'
import type { Group, Plan, TradeDraft } from '../api'
import { calcTrade, pickPlan } from '../lib/calc'
import { pct, yen } from '../App'

interface Props {
  initial: TradeDraft
  plans: Plan[]
  groups: Group[]
  holidays: ReadonlySet<string>
  onClose: () => void
  onSave: (d: TradeDraft) => Promise<void>
  onDelete?: () => Promise<void>
}

export function TradeForm({ initial, plans, groups, holidays, onClose, onSave, onDelete }: Props) {
  const [d, setD] = useState<TradeDraft>(initial)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = <K extends keyof TradeDraft>(k: K, v: TradeDraft[K]) => setD((p) => ({ ...p, [k]: v }))
  // 区分・開始日が変わったら、その日に有効な料率セットを自動選択（手動で変更も可）
  const setAuto = (patch: Partial<TradeDraft>) =>
    setD((p) => {
      const next = { ...p, ...patch }
      const picked = pickPlan(plans, next.group_id, next.start_date)
      return picked ? { ...next, rate_set_id: picked.id } : next
    })
  const planOptions = plans.filter((p) => !d.group_id || p.group_id === d.group_id || p.group_id === null)
  const n = (s: string) => (s === '' ? 0 : Number(s))
  const plan = plans.find((p) => p.id === d.rate_set_id) ?? null
  const c = useMemo(() => calcTrade(d, plan, holidays), [d, plan, holidays])
  const reversed = d.start_date && d.end_date && d.end_date < d.start_date

  async function run(f: () => Promise<void>) {
    setBusy(true); setErr('')
    try { await f() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }

  return (
    <div className="sheet" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()}>
        <h2>{d.id ? '取引を編集' : '取引を追加'}</h2>
        <div className="form">
          <label className="full">名称<input value={d.name} onChange={(e) => set('name', e.target.value)} /></label>
          <label>コード<input inputMode="numeric" value={d.code ?? ''} onChange={(e) => set('code', e.target.value || null)} /></label>
          <label>内容<input value={d.kind ?? ''} onChange={(e) => set('kind', e.target.value || null)} /></label>
          <label>対象年<input inputMode="numeric" value={d.target_year ?? ''} onChange={(e) => set('target_year', n(e.target.value) || null)} /></label>
          <label>対象月<input inputMode="numeric" value={d.target_month ?? ''} onChange={(e) => set('target_month', n(e.target.value) || null)} /></label>
          <label>金額（円）<input inputMode="numeric" value={d.amount || ''} onChange={(e) => set('amount', n(e.target.value))} /></label>
          <label>単価（円）<input inputMode="numeric" value={d.unit_price || ''} onChange={(e) => set('unit_price', n(e.target.value))} /></label>
          <label>数量<input inputMode="numeric" value={d.qty || ''} onChange={(e) => set('qty', n(e.target.value))} /></label>
          <label>区分
            <select value={d.group_id ?? ''} onChange={(e) => setAuto({ group_id: e.target.value ? +e.target.value : null })}>
              <option value="">未設定</option>
              {groups.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label>料率セット
            <select value={d.rate_set_id ?? ''} onChange={(e) => set('rate_set_id', e.target.value ? +e.target.value : null)}>
              <option value="">未選択</option>
              {planOptions.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <label>開始日<input type="date" value={d.start_date ?? ''} onChange={(e) => setAuto({ start_date: e.target.value || null })} /></label>
          <label>終了日<input type="date" value={d.end_date ?? ''} onChange={(e) => set('end_date', e.target.value || null)} /></label>
          <label className="full">備考<input value={d.note ?? ''} onChange={(e) => set('note', e.target.value || null)} /></label>
          <label className="full" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={!!d.checked} onChange={(e) => set('checked', e.target.checked ? 1 : 0)} /> 確認済み
          </label>
        </div>

        <div className="preview" style={{ marginTop: 10 }}>
          {reversed && <div className="neg">終了日が開始日より前です</div>}
          {c.days === null ? '開始日・終了日・料率セットを入れると計算します' : (
            <>起点 {c.from_date} → 終点 {c.to_date}（{c.days}日）<br />
              率A {yen(c.fee_a)} + 率B {yen(c.fee_b)} = コスト {yen(c.cost)}円<br />
              <b>利益 {yen(c.profit)}円（{pct(c.profit_rate)}）</b></>
          )}
        </div>
        {err && <p className="neg">{err}</p>}
        <div className="bar" style={{ marginTop: 10 }}>
          {onDelete && <button className="dng" disabled={busy} onClick={() => confirm('削除しますか？') && run(onDelete)}>削除</button>}
          <span className="sp" />
          <button onClick={onClose}>閉じる</button>
          <button className="pri" disabled={busy || !d.name} onClick={() => run(() => onSave(d))}>保存</button>
        </div>
      </div>
    </div>
  )
}
