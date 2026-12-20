import { useState } from 'react'
import { api, type Group, type Holiday, type Plan } from '../api'
import { ownersOf } from '../lib/calc'

const pctText = (v: number) => String(+(v * 100).toFixed(4))
const toRate = (s: string) => Math.round((parseFloat(s) || 0) * 10000) / 1000000 // % → 小数（6桁）

function RateCard({ plan, onSave }: { plan: Plan; onSave: (p: Plan) => Promise<void> }) {
  const [a, setA] = useState(pctText(plan.rate_a))
  const [b, setB] = useState(pctText(plan.rate_b))
  const dirty = toRate(a) !== plan.rate_a || toRate(b) !== plan.rate_b
  return (
    <div className="card">
      <div className="row"><b>{plan.label}</b></div>
      <div className="rate" style={{ marginTop: 8 }}>
        <label className="lab">貸株料率（年）<span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input inputMode="decimal" value={a} onChange={(e) => setA(e.target.value)} style={{ width: '100%', textAlign: 'right' }} />%</span></label>
        <label className="lab">買付金利（年・1日分）<span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input inputMode="decimal" value={b} onChange={(e) => setB(e.target.value)} style={{ width: '100%', textAlign: 'right' }} />%</span></label>
      </div>
      {dirty && (
        <div className="bar" style={{ marginTop: 8, marginBottom: 0 }}>
          <span className="mut">変更は以降の取引から。過去の取引は旧料率のまま</span><span className="sp" />
          <button className="pri" onClick={() => onSave({ ...plan, rate_a: toRate(a), rate_b: toRate(b) })}>保存</button>
        </div>
      )}
    </div>
  )
}

export function Settings({ plans, holidays, groups, reload, onLogout }: { plans: Plan[]; holidays: Holiday[]; groups: Group[]; reload: () => Promise<void>; onLogout: () => void }) {
  const [g, setG] = useState<Partial<Group>>({ name: '', provider: '', attr: '' })
  const [newOwner, setNewOwner] = useState('')
  const [hd, setHd] = useState('')
  const [hn, setHn] = useState('休業日')
  const [err, setErr] = useState('')
  const wrap = async (f: () => Promise<unknown>) => {
    try { await f(); setErr(''); await reload() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
  }
  const active = plans.filter((x) => !x.archived)
  const old = plans.filter((x) => x.archived)
  const toggleSet = (grp: Group, id: number) => {
    const cur = grp.set_ids ?? active.map((x) => x.id)
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
    return wrap(() => api.saveGroup({ ...grp, set_ids: next }))
  }

  return (
    <>
      {err && <div className="warn">{err}</div>}
      <h2>料率</h2>
      {active.map((x) => <RateCard key={x.id} plan={x} onSave={(p) => wrap(() => api.savePlan(p))} />)}
      {active.length === 0 && <p className="mut">料率がありません。</p>}

      <details>
        <summary>区分（{groups.length}）</summary>
        {groups.map((x) => (
          <div className="card" key={x.id}>
            <div className="row">
              <span onClick={() => setG(x)} style={{ cursor: 'pointer' }}><b>{x.name}</b> <span className="mut">{x.attr ? `${x.attr} / ` : ''}{x.provider}</span></span>
              <button className="dng" onClick={() => confirm(`${x.name} を削除しますか？`) && wrap(() => api.deleteGroup(x.id))}>削除</button>
            </div>
            <div className="chips" style={{ marginBottom: 0 }}>
              {active.map((st) => {
                const on = (x.set_ids ?? active.map((s2) => s2.id)).includes(st.id)
                return <button key={st.id} className={`chip ${on ? 'on' : ''}`} style={{ padding: '6px 10px' }} onClick={() => toggleSet(x, st.id)}>{st.short ?? st.label}</button>
              })}
            </div>
          </div>
        ))}
        <div className="card">
          <div className="lab">名義を追加（今の名義の区分と料率の設定をコピー）</div>
          <div className="bar" style={{ marginBottom: 0, marginTop: 6 }}>
            <input value={newOwner} onChange={(e) => setNewOwner(e.target.value)} placeholder="例: E" style={{ width: 100 }} />
            <button className="pri" disabled={!newOwner.trim() || ownersOf(groups).includes(newOwner.trim())}
              onClick={() => wrap(async () => {
                const base = ownersOf(groups)[0]
                for (const x of groups.filter((g) => g.attr === base)) await api.saveGroup({ name: x.name, provider: x.provider, attr: newOwner.trim(), set_ids: x.set_ids })
                setNewOwner('')
              })}>追加</button>
          </div>
        </div>
        <div className="card form">
          <label>区分名<input value={g.name ?? ''} onChange={(e) => setG({ ...g, name: e.target.value })} /></label>
          <label>名義（Y / E など）<input value={g.attr ?? ''} onChange={(e) => setG({ ...g, attr: e.target.value })} /></label>
          <label className="full">提供元<input value={g.provider ?? ''} onChange={(e) => setG({ ...g, provider: e.target.value })} /></label>
          <span className="full" style={{ display: 'flex', gap: 8 }}>
            <button className="pri" disabled={!g.name} onClick={() => wrap(async () => { await api.saveGroup(g); setG({ name: '', provider: '', attr: '' }) })}>{g.id ? '更新' : '追加'}</button>
            {g.id && <button onClick={() => setG({ name: '', provider: '', attr: '' })}>新規入力に戻す</button>}
          </span>
        </div>
      </details>

      <details>
        <summary>休業日（{holidays.length}）</summary>
        <p className="mut">起点・終点の営業日計算に使います。年初に翌年分を追加してください。</p>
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
      </details>

      {old.length > 0 && (
        <details>
          <summary>旧料率（過去の取引用・{old.length}）</summary>
          {old.map((x) => (
            <div className="card row" key={x.id}>
              <b>{x.label}</b>
              <span className="mut">率A {pctText(x.rate_a)}%{x.divisor !== 1 && ` ÷${x.divisor}`} / 率B {pctText(x.rate_b)}%</span>
            </div>
          ))}
        </details>
      )}

      <p><button onClick={() => wrap(() => api.refresh())}>GitHub から再読込</button></p>
      <p><button onClick={onLogout}>切断（端末のトークンを削除）</button></p>
    </>
  )
}
