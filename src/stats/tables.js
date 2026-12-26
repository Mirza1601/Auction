import { useSearchParams } from 'react-router-dom'
export function useSort(prefix, initial, keys) {
  const [params, set] = useSearchParams()
  const column = params.get(prefix + 'Sort')
  const key = keys.includes(column) ? column : initial.key
  const dir = ['asc', 'desc'].includes(params.get(prefix + 'Dir'))
    ? params.get(prefix + 'Dir')
    : initial.dir
  function choose(k, text = false) {
    const next = k === key ? (dir === 'asc' ? 'desc' : 'asc') : text ? 'asc' : 'desc'
    set((p) => {
      p.set(prefix + 'Sort', k)
      p.set(prefix + 'Dir', next)
      return p
    })
  }
  return {
    key,
    dir,
    choose,
    aria: (k) => (key !== k ? 'none' : dir === 'asc' ? 'ascending' : 'descending'),
    arrow: (k) => (key !== k ? '' : dir === 'asc' ? ' ↑' : ' ↓'),
  }
}
export function download(name, rows) {
  const quote = (x) => {
    let v = String(x ?? '')
    if (/^\s*[=+@-]/.test(v)) v = "'" + v
    return '"' + v.replaceAll('"', '""') + '"'
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob(['\uFEFF' + rows.map((r) => r.map(quote).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  )
  a.download = name + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
