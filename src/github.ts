// GitHub Contents API で非公開リポジトリの JSON ファイルを読み書きする。
// 認証: fine-grained PAT（対象リポジトリのみ、Contents: Read and write）。
export interface GhConfig {
  token: string
  repo: string // org/name（データ置き場。非公開）
  path: string
}

const KEY = 'lg_cfg'
export const DEFAULT_PATH = 'store/store.json'

export function getConfig(): GhConfig | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<GhConfig> | null
    return v?.token && v.repo ? { token: v.token, repo: v.repo, path: v.path ?? DEFAULT_PATH } : null
  } catch {
    return null
  }
}
export const setConfig = (c: GhConfig) => localStorage.setItem(KEY, JSON.stringify(c))
export const clearConfig = () => localStorage.removeItem(KEY)

export class AuthError extends Error {}
export class ConflictError extends Error {}

const b64encode = (s: string) => {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
const b64decode = (s: string) => {
  const bin = atob(s.replace(/\s/g, ''))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

const headers = (c: GhConfig) => ({
  authorization: `Bearer ${c.token}`,
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28',
})
const url = (c: GhConfig) => `https://api.github.com/repos/${c.repo}/contents/${c.path.split('/').map(encodeURIComponent).join('/')}`

export async function ghGet(c: GhConfig): Promise<{ text: string; sha: string } | null> {
  // no-store: PUT 直後に古い応答（ブラウザ HTTP キャッシュ）を読まないため
  const r = await fetch(`${url(c)}?t=${Date.now()}`, { headers: headers(c), cache: 'no-store' })
  if (r.status === 404) {
    // fine-grained トークンは、権限のないリポジトリも 404 で返す。リポジトリ自体が見えるか確認してから「ファイルなし」と判断する。
    const repo = await fetch(`https://api.github.com/repos/${c.repo}`, { headers: headers(c), cache: 'no-store' })
    if (!repo.ok) throw new AuthError(`リポジトリ ${c.repo} にアクセスできません。名前とトークンの対象リポジトリ（Contents: Read and write）を確認してください`)
    return null
  }
  if (r.status === 401 || r.status === 403) throw new AuthError(`GitHub 認証エラー (${r.status})`)
  if (!r.ok) throw new Error(`GitHub 読込失敗 (${r.status})`)
  const j = (await r.json()) as { content?: string; sha: string; encoding?: string }
  if (!j.content) throw new Error('ファイルが大きすぎて読み込めません（1MB 超）')
  return { text: b64decode(j.content), sha: j.sha }
}

export async function ghPut(c: GhConfig, text: string, sha: string | null, message: string): Promise<string> {
  const r = await fetch(url(c), {
    method: 'PUT',
    headers: { ...headers(c), 'content-type': 'application/json' },
    body: JSON.stringify({ message, content: b64encode(text), ...(sha ? { sha } : {}) }),
  })
  if (r.status === 401 || r.status === 403 || r.status === 404) throw new AuthError(`GitHub 書込エラー (${r.status})。トークンの対象リポジトリと権限（Contents: Read and write）を確認してください`)
  if (r.status === 409 || r.status === 422) throw new ConflictError('他の端末で更新されています')
  if (!r.ok) throw new Error(`GitHub 保存失敗 (${r.status})`)
  return ((await r.json()) as { content: { sha: string } }).content.sha
}
