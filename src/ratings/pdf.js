// PDF content order puts dismissals before the batter's figures. Rebuild visual rows.
export async function readPages(pdf, bytes) {
  const loading = pdf.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 })
  try {
    const doc = await loading.promise
    const pages = []
    for (let i = 1; i <= doc.numPages; i++) {
      const { items } = await (await doc.getPage(i)).getTextContent()
      const rows = []
      for (const item of items
        .filter((t) => t.str?.trim())
        .sort((a, b) => b.transform[5] - a.transform[5])) {
        const y = item.transform[5]
        if (!rows.length || Math.abs(rows.at(-1).y - y) > 1) rows.push({ y, cells: [] })
        rows.at(-1).cells.push(item)
      }
      pages.push(
        rows
          .map(({ cells }) =>
            cells
              .sort((a, b) => a.transform[4] - b.transform[4])
              .map((t) => t.str.trim())
              .join(' ')
              .replace(/\s+/g, ' '),
          )
          .filter((line) => !/^Powered by TCPDF/i.test(line)),
      )
    }
    return pages
  } finally {
    await loading.destroy()
  }
}

export async function fileHash(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}
