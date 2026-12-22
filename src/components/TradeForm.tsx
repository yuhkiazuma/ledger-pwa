import { useMemo, useState } from 'react'
import type { Group, Plan, Trade, TradeDraft } from '../api'
import { buildPresets, calcTrade, needsReading, suggestNames, nextBusinessDay, ownersOf, type Preset } from '../lib/calc'
import { pct, yen } from '../App'

interface Props {
  initial: TradeDraft
  plans: Plan[]
  groups: Group[]
  history: Trade[] // 過去の取引（名称の候補と前回値の自動入力に使う）
  holidays: ReadonlySet<string>
  onClose: () => void
  onSave: (d: TradeDraft) => Promise<void>
  onDelete?: () => Promise<void>
}

const LAST_KEY = 'lg_last_preset'
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const QTY = [100, 200, 300, 500]

export function TradeForm({ initial, plans, groups, history, holidays, onClose, onSave, onDelete }: Props) {
  const isNew = !initial.id
  const owners = useMemo(() => ownersOf(groups), [groups])
  const multi = owners.length >= 2
  const dispGroups = groups // 名義は先頭のチップで選ぶので、区分名には名義を付けない
  const presets = useMemo(() => {
    const p = buildPresets(dispGroups, plans)
    // 編集中の取引が旧料率を使っている場合は、その組み合わせも選択肢に加える
    if (initial.rate_set_id && !p.some((x) => x.rate_set_id === initial.rate_set_id && x.group_id === initial.group_id)) {
      const st = plans.find((x) => x.id === initial.rate_set_id)
      const g = dispGroups.find((x) => x.id === initial.group_id)
      if (st) p.push({ key: 'cur', group_id: initial.group_id, rate_set_id: st.id, label: `${g?.name ?? ''} ${st.label}`.trim() })
    }
    return p
  }, [dispGroups, plans, initial])

  const [d, setD] = useState<TradeDraft>(() => {
    if (!isNew) return initial
    const last = localStorage.getItem(LAST_KEY)
    const pick = presets.find((x) => x.key === last) ?? presets[0]
    const start = today()
    return {
      ...initial,
      start_date: start,
      end_date: nextBusinessDay(start, holidays),
      rate_set_id: pick?.rate_set_id ?? null,
      group_id: pick?.group_id ?? null,
    }
  })
  const [endTouched, setEndTouched] = useState(!isNew)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const set = <K extends keyof TradeDraft>(k: K, v: TradeDraft[K]) => setD((p) => ({ ...p, [k]: v }))
  const n = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0
  const plan = plans.find((p) => p.id === d.rate_set_id) ?? null
  const c = useMemo(() => calcTrade(d, plan, holidays), [d, plan, holidays])
  const ownerOf = (gid: number | null) => groups.find((g) => g.id === gid)?.attr ?? null
  const owner = ownerOf(d.group_id) ?? owners[0] ?? null
  const shownPresets = multi ? presets.filter((p) => ownerOf(p.group_id) === owner || p.key === 'cur') : presets
  const selected = presets.find((p) => p.rate_set_id === d.rate_set_id && p.group_id === d.group_id)

  const suggestions = useMemo(() => suggestNames(history, d.name), [history, d.name])
  const prev = useMemo(() => history.filter((t) => t.name === d.name).sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''))[0], [history, d.name])

  function pickOwner(o: string) {
    // 同じ提供元・同じ料率を、選んだ名義の側で選び直す（なければその名義の先頭）
    const cur = groups.find((g) => g.id === d.group_id)
    const cand = presets.filter((p) => ownerOf(p.group_id) === o)
    const same = cand.find((p) => groups.find((g) => g.id === p.group_id)?.name === cur?.name && p.rate_set_id === d.rate_set_id)
    const pick = same ?? cand[0]
    if (pick) pickPreset(pick)
  }
  function pickPreset(p: Preset) {
    setD((x) => ({ ...x, rate_set_id: p.rate_set_id, group_id: p.group_id }))
    localStorage.setItem(LAST_KEY, p.key)
  }
  function onName(v: string) {
    setD((x) => {
      const hit = isNew && x.name !== v ? history.filter((t) => t.name === v).sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''))[0] : undefined
      // 既知の銘柄は、前回の金額・数量・種別を引き継ぐ（単価は日々変わるので引き継がない）
      return hit ? { ...x, name: v, amount: hit.amount, qty: hit.qty, kind: hit.kind, kana: hit.kana ?? null } : { ...x, name: v }
    })
  }
  function onStart(v: string) {
    setD((x) => ({ ...x, start_date: v || null, end_date: !endTouched && v ? nextBusinessDay(v, holidays) : x.end_date }))
  }

  const ready = !!d.name && d.amount > 0 && d.unit_price > 0 && d.qty > 0 && !!d.start_date && !!d.end_date && !!plan
  const reversed = d.start_date && d.end_date && d.end_date < d.start_date

  const kindChips = useMemo(() => {
    const cnt = new Map<string, number>()
    for (const h of history) { const k = h.kind?.trim(); if (k) cnt.set(k, (cnt.get(k) ?? 0) + 1) }
    const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 6)
    const base = ['クーポン', '自社製品', 'QUO', 'カタログ', 'ギフトカード', '図書カード']
    const all = [...new Set([...top, ...base])].slice(0, 8)
    return d.kind && !all.includes(d.kind) ? [...all, d.kind] : all
  }, [history, d.kind])

  async function save() {
    setBusy(true); setErr('')
    try {
      const base = d.start_date ?? today()
      await onSave({
        ...d,
        target_year: d.target_year ?? +base.slice(0, 4),
        target_month: d.target_month ?? +base.slice(5, 7),
      })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e)); setBusy(false)
    }
  }

  return (
    <div className="sheet" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()}>
        <div className="bar" style={{ marginBottom: 6 }}>
          <b>{isNew ? '取引を追加' : '取引を編集'}</b><span className="sp" />
          <button onClick={onClose}>閉じる</button>
        </div>

        {multi && (
          <div className="chips">
            {owners.map((o) => <button key={o} className={`chip ${owner === o ? 'on' : ''}`} onClick={() => pickOwner(o)}>{o}</button>)}
          </div>
        )}
        <div className="chips">
          {shownPresets.map((p) => (
            <button key={p.key} className={`chip ${selected?.key === p.key || (selected === undefined && false) ? 'on' : ''}`} onClick={() => pickPreset(p)}>{p.label}</button>
          ))}
        </div>

        <div className="form">
          <label className="full">名称
            <input value={d.name} onChange={(e) => onName(e.target.value)} autoFocus={isNew} placeholder="例: ○○食品（読みでも検索できます）" />
            {suggestions.length > 0 && (
              <span className="chips" style={{ margin: '6px 0 0' }}>
                {suggestions.map((x) => <button key={x} className="chip" style={{ padding: '6px 12px' }} onClick={() => onName(x)}>{x}</button>)}
              </span>
            )}
          </label>
          {needsReading(d.name) && (
            <label className="full">読み（並び替え用・ひらがな）
              <input value={d.kana ?? ''} onChange={(e) => set('kana', e.target.value || null)} placeholder="例: かたくら" />
            </label>
          )}
          <div className="full">
            <div className="lab">優待の内容</div>
            <div className="chips" style={{ margin: '6px 0' }}>
              {kindChips.map((k) => (
                <button key={k} className={`chip ${d.kind === k ? 'on' : ''}`} style={{ padding: '8px 12px' }} onClick={() => set('kind', d.kind === k ? null : k)}>{k}</button>
              ))}
            </div>
            <input value={d.kind ?? ''} onChange={(e) => set('kind', e.target.value || null)} placeholder="その他は自由入力（例: 食事券）" />
          </div>
          <label>優待価値（100株あたり・円）<input inputMode="numeric" value={d.amount || ''} onChange={(e) => set('amount', n(e.target.value))} placeholder="3000" />{d.qty > 0 && d.amount > 0 && d.qty !== 100 && <span className="mut">{d.qty}株で {Math.round((d.amount * d.qty) / 100).toLocaleString()}円</span>}</label>
          <label>取得単価（円）<input inputMode="numeric" value={d.unit_price || ''} onChange={(e) => set('unit_price', n(e.target.value))} placeholder={prev ? String(prev.unit_price) : '319'} /></label>
          <div className="full">
            <div className="lab">数量</div>
            <div className="chips">
              {QTY.map((q) => <button key={q} className={`chip ${d.qty === q ? 'on' : ''}`} onClick={() => set('qty', q)}>{q}</button>)}
              <input className="qty" inputMode="numeric" value={d.qty || ''} onChange={(e) => set('qty', n(e.target.value))} />
            </div>
          </div>
          <label>開始日<input type="date" value={d.start_date ?? ''} onChange={(e) => onStart(e.target.value)} /></label>
          <label>終了日<input type="date" value={d.end_date ?? ''} onChange={(e) => { setEndTouched(true); set('end_date', e.target.value || null) }} /></label>
        </div>

        <div className={`result ${c.profit !== null && c.profit <= 0 ? 'bad' : ''}`}>
          {reversed ? <span className="neg">終了日が開始日より前です</span> : c.cost === null ? (
            <span className="mut">{ready ? '' : '名称・優待価値・取得単価を入れると利益が出ます'}</span>
          ) : (
            <>
              <div className="big">{yen(c.profit)}<small>円</small> <span className="mut">{pct(c.profit_rate)}</span></div>
              <div className="mut">コスト {yen(c.cost)}円 ・ {c.days}日（{c.from_date} → {c.to_date}）</div>
            </>
          )}
        </div>

        <details open={more} onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)}>
          <summary>詳細</summary>
          <div className="form" style={{ marginTop: 8 }}>
            <label>対象年<input inputMode="numeric" value={d.target_year ?? ''} placeholder="自動" onChange={(e) => set('target_year', n(e.target.value) || null)} /></label>
            <label>対象月<input inputMode="numeric" value={d.target_month ?? ''} placeholder="自動" onChange={(e) => set('target_month', n(e.target.value) || null)} /></label>
            <label>コード<input inputMode="numeric" value={d.code ?? ''} onChange={(e) => set('code', e.target.value || null)} /></label>
            <label className="full">備考<input value={d.note ?? ''} onChange={(e) => set('note', e.target.value || null)} /></label>
            <label className="full" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={!!d.checked} onChange={(e) => set('checked', e.target.checked ? 1 : 0)} /> 確認済み
            </label>
          </div>
        </details>

        {err && <p className="neg">{err}</p>}
        <div className="bar savebar">
          {onDelete && <button className="dng" disabled={busy} onClick={() => confirm('削除しますか？') && onDelete()}>削除</button>}
          <span className="sp" />
          <button className="pri big-btn" disabled={busy || !ready} onClick={save}>{busy ? '保存中…' : '保存'}</button>
        </div>
      </div>
    </div>
  )
}
