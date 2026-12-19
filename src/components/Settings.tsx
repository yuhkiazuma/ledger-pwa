import { useState } from 'react'
import { api, type Group, type Holiday, type Plan } from '../api'

const blank: Partial<Plan> = { label: '', rate_a: 0.039, divisor: 1, rate_b: 0, valid_from: null, valid_to: null, group_id: null }
const blankGrp: Partial<Group> = { name: '', provider: '', note: '', attr: '' }

export function Settings({ plans, holidays, groups, reload, onLogout }: { plans: Plan[]; holidays: Holiday[]; groups: Group[]; reload: () => Promise<void>; onLogout: () => void }) {
  const [p, setP] = useState<Partial<Plan>>(blank)
  const [a, setA] = useState<Partial<Group>>(blankGrp)
  const [hd, setHd] = useState('')
  const [hn, setHn] = useState('休業日')
  const [err, setErr] = useState('')
  const wrap = async (f: () => Promise<unknown>) => {
    try { await f(); setErr(''); await reload() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <>
      {err && <div className="warn">{err}</div>}
      <h2>区分</h2>
      <p className="mut">区分 = 属性 × 提供元（例: Y A、E B）。属性ごとに利益表で集計します。区分ごとの率を下の料率セットで持ちます。</p>
      {groups.map((x) => (
        <div className="card row" key={x.id}>
          <span onClick={() => setA(x)} style={{ cursor: 'pointer' }}><b>{x.name}</b> <span className="mut">{x.attr ? `属性 ${x.attr} / ` : ''}{x.provider}</span></span>
          <button className="dng" onClick={() => confirm(`${x.name} を削除しますか？`) && wrap(() => api.deleteGroup(x.id))}>削除</button>
        </div>
      ))}
      <div className="card form">
        <label>属性（Y / E など）<input value={a.attr ?? ''} onChange={(e) => setA({ ...a, attr: e.target.value })} /></label>
        <label>区分名（例: Y A）<input value={a.name ?? ''} onChange={(e) => setA({ ...a, name: e.target.value })} /></label>
        <label className="full">提供元<input value={a.provider ?? ''} onChange={(e) => setA({ ...a, provider: e.target.value })} /></label>
        <span className="full" style={{ display: 'flex', gap: 8 }}>
          <button className="pri" disabled={!a.name} onClick={() => wrap(async () => { await api.saveGroup(a); setA(blankGrp) })}>{a.id ? '更新' : '追加'}</button>
          {a.id && <button onClick={() => setA(blankGrp)}>新規入力に戻す</button>}
        </span>
      </div>

      <h2>料率セット</h2>
      <p className="mut">料率が改定されたら、旧セットの「終了日」を入れ、新しいセットを「開始日」付きで追加してください。取引入力時は区分と開始日から有効なセットが自動で選ばれます。</p>
      {plans.map((x) => (
        <div className="card row" key={x.id}>
          <span onClick={() => setP(x)} style={{ cursor: 'pointer' }}>
            <b>{x.label}</b> <span className="mut">{groups.find((a) => a.id === x.group_id)?.name ?? '区分未設定'}</span><br />
            <span className="mut">率A {(x.rate_a * 100).toFixed(2)}%{x.divisor !== 1 && ` ÷${x.divisor}`} / 率B {(x.rate_b * 100).toFixed(2)}%{(x.valid_from || x.valid_to) && ` / ${x.valid_from ?? '〜'}〜${x.valid_to ?? ''}`}</span>
          </span>
          <button className="dng" onClick={() => confirm(`${x.label} を削除しますか？`) && wrap(() => api.deletePlan(x.id))}>削除</button>
        </div>
      ))}
      <div className="card form">
        <label className="full">名称（例: 標準）<input value={p.label ?? ''} onChange={(e) => setP({ ...p, label: e.target.value })} /></label>
        <label>年率A（0.039 = 3.9%）<input inputMode="decimal" value={p.rate_a ?? ''} onChange={(e) => setP({ ...p, rate_a: Number(e.target.value) })} /></label>
        <label>除数（3 など）<input inputMode="decimal" value={p.divisor ?? ''} onChange={(e) => setP({ ...p, divisor: Number(e.target.value) })} /></label>
        <label>年率B<input inputMode="decimal" value={p.rate_b ?? ''} onChange={(e) => setP({ ...p, rate_b: Number(e.target.value) })} /></label>
        <label>区分
          <select value={p.group_id ?? ''} onChange={(e) => setP({ ...p, group_id: e.target.value ? +e.target.value : null })}>
            <option value="">未設定</option>
            {groups.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label>適用開始日<input type="date" value={p.valid_from ?? ''} onChange={(e) => setP({ ...p, valid_from: e.target.value || null })} /></label>
        <label>適用終了日<input type="date" value={p.valid_to ?? ''} onChange={(e) => setP({ ...p, valid_to: e.target.value || null })} /></label>
        <span className="full" style={{ display: 'flex', gap: 8 }}>
          <button className="pri" disabled={!p.label} onClick={() => wrap(async () => { await api.savePlan(p); setP(blank) })}>{p.id ? '更新' : '追加'}</button>
          {p.id && <button onClick={() => setP(blank)}>新規入力に戻す</button>}
        </span>
      </div>

      <h2>休業日</h2>
      <p className="mut">起点・終点の営業日計算に使います。年初に翌年分を追加してください（公式カレンダーで確認）。</p>
      <div className="card bar">
        <input type="date" value={hd} onChange={(e) => setHd(e.target.value)} />
        <input value={hn} onChange={(e) => setHn(e.target.value)} style={{ width: 120 }} />
        <button className="pri" disabled={!hd} onClick={() => wrap(async () => { await api.addHoliday({ date: hd, name: hn }); setHd('') })}>追加</button>
      </div>
      <div className="card" style={{ maxHeight: 260, overflow: 'auto' }}>
        {holidays.slice().reverse().map((h) => (
          <div className="row" key={h.date}>
            <span>{h.date} <span className="mut">{h.name}</span></span>
            <button className="dng" onClick={() => wrap(() => api.deleteHoliday(h.date))}>×</button>
          </div>
        ))}
      </div>
      <p><button onClick={() => wrap(() => api.refresh())}>GitHub から再読込</button></p>
      <p><button onClick={onLogout}>切断（端末のトークンを削除）</button></p>
    </>
  )
}
