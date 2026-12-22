import { useCallback, useEffect, useMemo, useState } from 'react'
import { AuthError, api, type Group, type Holiday, type Plan, type Trade, type TradeDraft } from './api'
import { clearConfig, getConfig, setConfig, DEFAULT_PATH } from './github'
import { benefitOf, calcTrade, compareByName, FY_MONTHS, groupLabel, ownersOf, fiscalYear, fyLabel, summarize, tradeFY, tradeYM, type TradeCalc } from './lib/calc'
import { TradeForm } from './components/TradeForm'
import { Profit } from './components/Profit'
import { Settings } from './components/Settings'

type Tab = 'list' | 'profit' | 'settings'
export const yen = (n: number | null) => (n === null ? '—' : Math.round(n).toLocaleString('ja-JP'))
export const pct = (n: number | null) => (n === null ? '—' : `${(n * 100).toFixed(1)}%`)

export default function App() {
  const [authed, setAuthed] = useState(!!getConfig())
  if (!authed) return <Login onDone={() => setAuthed(true)} />
  return <Main onLogout={() => { clearConfig(); setAuthed(false) }} />
}

function Login({ onDone }: { onDone: () => void }) {
  const [token, setToken] = useState('')
  const [repo, setRepo] = useState('')
  return (
    <main>
      <h2>Ledger</h2>
      <div className="card">
        <p className="mut">データは GitHub の非公開リポジトリ（<code>{DEFAULT_PATH}</code>）に保存されます。対象リポジトリ限定・Contents の読み書き権限の fine-grained トークンを入力してください。トークンはこの端末の localStorage にのみ保存されます。</p>
        <p><input value={repo} onChange={(e) => setRepo(e.target.value.trim())} placeholder="owner/repo（データ用の非公開リポジトリ）" style={{ width: '100%' }} /></p>
        <p><input type="password" value={token} onChange={(e) => setToken(e.target.value.trim())} placeholder="github_pat_..." style={{ width: '100%' }} /></p>
        <p><button className="pri" disabled={!token || !/^[\w.-]+\/[\w.-]+$/.test(repo)} onClick={() => { setConfig({ token, repo, path: DEFAULT_PATH }); onDone() }}>接続</button></p>
      </div>
    </main>
  )
}

function Main({ onLogout }: { onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('list')
  const [fy, setFy] = useState(() => { const d = new Date(); return fiscalYear(d.getFullYear(), d.getMonth() + 1) })
  const [plans, setPlans] = useState<Plan[]>([])
  const [all, setAll] = useState<Trade[]>([])
  const [holidays, setHolidays] = useState<Holiday[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [grp, setAcct] = useState(0)
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState<TradeDraft | null>(null)
  const [month, setMonth] = useState(0)
  const [sort, setSort] = useState<'name' | 'date'>(() => (localStorage.getItem('lg_sort') === 'date' ? 'date' : 'name'))

  const load = useCallback(async () => {
    try {
      const [p, h, a, al] = await Promise.all([api.plans(), api.holidays(), api.groups(), api.trades()])
      setAll(al); setPlans(p); setHolidays(h); setGroups(a); setErr('')
    } catch (e) {
      if (e instanceof AuthError) return onLogout()
      setErr(String(e instanceof Error ? e.message : e))
    }
  }, [onLogout])
  useEffect(() => { void load() }, [load])

  const multi = ownersOf(groups).length >= 2
  const hset = useMemo(() => new Set(holidays.map((h) => h.date)), [holidays])
  const planMap = useMemo(() => new Map(plans.map((p) => [p.id, p])), [plans])
  const rows = useMemo(
    () => all.filter((t) => tradeFY(t) === fy).map((t) => {
      const plan = t.rate_set_id ? planMap.get(t.rate_set_id) ?? null : null
      // 区分は取引の指定を優先し、なければ料率セットの区分を使う
      return { t, c: calcTrade(t, plan, hset), group_id: t.group_id ?? plan?.group_id ?? null }
    }),
    [all, fy, planMap, hset],
  )

  const shown = rows.filter(({ t, group_id }) => (month === 0 || tradeYM(t)?.[1] === month) && (grp === 0 || (grp === -1 ? group_id === null : group_id === grp)))
  const sorted = useMemo(() => [...shown].sort(sort === 'name'
    ? (a, b) => compareByName(a.t, b.t) || (b.t.start_date ?? '').localeCompare(a.t.start_date ?? '')
    : (a, b) => (b.t.start_date ?? '9999').localeCompare(a.t.start_date ?? '9999') || b.t.id - a.t.id), [shown, sort])
  const sum = summarize(shown.map(({ t, c }) => ({ key: 'all', amt: benefitOf(t), calc: c })))[0]

  return (
    <>
      <main>
        {err && <div className="warn">{err}</div>}
        <div className="bar">
          {tab !== 'settings' && (
            <select value={fy} onChange={(e) => setFy(+e.target.value)}>
              {Array.from({ length: 7 }, (_, i) => fiscalYear(new Date().getFullYear(), new Date().getMonth() + 1) + 1 - i).map((y) => <option key={y} value={y}>{fyLabel(y)}</option>)}
            </select>
          )}
          {tab === 'list' && (
            <span className="seg">
              {([['name', 'あいうえお順'], ['date', '日付順']] as const).map(([k, l]) => (
                <button key={k} className={sort === k ? 'on' : ''} onClick={() => { setSort(k); localStorage.setItem('lg_sort', k) }}>{l}</button>
              ))}
            </span>
          )}
          {tab === 'list' && (
            <select value={month} onChange={(e) => setMonth(+e.target.value)}>
              <option value={0}>全月</option>
              {FY_MONTHS.map((m) => <option key={m} value={m}>{m}月</option>)}
            </select>
          )}
          {tab === 'list' && (
            <select value={grp} onChange={(e) => setAcct(+e.target.value)}>
              <option value={0}>全区分</option>
              {groups.map((a) => <option key={a.id} value={a.id}>{groupLabel(a, multi)}</option>)}
              <option value={-1}>区分未設定</option>
            </select>
          )}
          {tab === 'list' && (
            <button className="pri fab" onClick={() => setEditing({
              code: null, name: '', target_year: null, target_month: null, kind: null, amount: 0, unit_price: 0,
              qty: 100, start_date: null, end_date: null, rate_set_id: null, checked: 0, note: null, group_id: grp > 0 ? grp : null,
            })}>＋ 取引</button>
          )}
        </div>

        {tab === 'list' && (
          <>
            {plans.every((p) => p.archived) && <div className="warn">料率が未登録です。</div>}
            {sum && (
              <div className="card row">
                <span className="mut">{sum.count}件 / 優待価値 {yen(sum.amt)}</span>
                <span>実利益 <b>{yen(sum.profit)}</b> <span className="mut">({pct(sum.rate)})</span></span>
              </div>
            )}
            {sorted.map(({ t, c, group_id }) => <TradeCard key={t.id} t={t} c={c} group={(() => { const g = groups.find((a) => a.id === group_id); return g ? groupLabel(g, multi) : null })()} rate={planMap.get(t.rate_set_id ?? -1)?.short ?? null} onEdit={() => setEditing(t)} onChecked={async (v) => { try { await api.setChecked(t.id, v) } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } await load() }} />)}
            {shown.length === 0 && <p className="mut">該当する取引はありません。</p>}
          </>
        )}
        {tab === 'profit' && <Profit rows={rows} fy={fy} groups={groups} />}
        {tab === 'settings' && <Settings plans={plans} holidays={holidays} groups={groups} reload={load} onLogout={onLogout} />}
      </main>

      <nav className="tabs">
        {([['list', '取引'], ['profit', '利益表'], ['settings', '設定']] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </nav>

      {editing && (
        <TradeForm
          initial={editing}
          plans={plans}
          groups={groups}
          history={all}
          holidays={hset}
          onClose={() => setEditing(null)}
          onSave={async (d) => { await api.saveTrade(d); setEditing(null); await load() }}
          onDelete={editing.id ? async () => { await api.deleteTrade(editing.id!); setEditing(null); await load() } : undefined}
        />
      )}
    </>
  )
}

function TradeCard({ t, c, group, rate, onEdit, onChecked }: { t: Trade; c: TradeCalc; group: string | null; rate: string | null; onEdit: () => void; onChecked: (v: boolean) => void }) {
  return (
    <div className="card">
      <div className="row" onClick={onEdit} style={{ cursor: 'pointer' }}>
        <span><b>{t.name}</b>{rate && <span className="tag">{rate}</span>}</span>
        <b className={c.profit !== null && c.profit <= 0 ? 'neg' : ''}>{c.profit === null ? '—' : `${yen(c.profit)}円`}</b>
      </div>
      <div className="row mut" onClick={onEdit} style={{ cursor: 'pointer' }}>
        <span>{group ?? '区分未設定'} · {t.kind ? `${t.kind} ` : ''}{yen(benefitOf(t))}円</span>
        <span>{pct(c.profit_rate)}</span>
      </div>
      <div className="row mut">
        <span>{t.start_date?.slice(5) ?? '未'} → {t.end_date?.slice(5) ?? '未'}{c.days !== null && ` · ${c.days}日 · コスト${yen(c.cost)}`}</span>
        <label><input type="checkbox" checked={!!t.checked} onChange={(e) => onChecked(e.target.checked)} /> 確認</label>
      </div>
    </div>
  )
}
