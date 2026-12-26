import { tables, score, heading, extras, filename } from './model.js'
const title = (c) => c.innings.map((i) => i.team).join(' v ')
const meta = (c) => 'Match ' + c.matchNumber + '   /   ' + heading(c)
export function save(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export async function workbook(c) {
  const { default: Excel } = await import('exceljs')
  const wb = new Excel.Workbook()
  function sheet(name, rows) {
    const s = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 2, xSplit: 1 }] })
    s.columns = [28, 42, 12, 12, 12, 12, 16].map((width) => ({ width }))
    for (const row of rows) {
      const r = s.addRow(
        row.map((v, i) => (v == null ? '—' : i === 1 && /^\d+\.\d$/.test(v) ? Number(v) : v)),
      )
      if (
        ['Batter', 'Bowler', 'Fall of wickets', 'Match', 'Total', 'Extras'].includes(row[0]) ||
        r.number === 1
      ) {
        r.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163048' } }
      }
      if (typeof row.at(-1) === 'number' && row.length >= 6) r.getCell(row.length).numFmt = '0.00'
      if (typeof row[3] === 'number' && row.length === 4) r.getCell(4).numFmt = '0.0'
      if (row.length === 3 && typeof row[2] === 'number') r.getCell(3).numFmt = '0.0'
      if (typeof r.getCell(2).value === 'number' && row.length === 6) r.getCell(2).numFmt = '0.0'
      r.height = 20
    }
  }
  sheet('Match info', [
    ['Auction Nexus', title(c)],
    ['Match', c.matchNumber],
    ['Date', c.playedOn || 'Undated'],
    ['Title', c.title || ''],
    ['Result', c.result],
  ])
  c.innings.forEach((i, n) => {
    const [bat, bowl, falls] = tables(i),
      e = i.extras
    sheet('Innings ' + (n + 1), [
      [i.team, score(i)],
      ...bat,
      ['Extras', 'B', 'LB', 'WD', 'NB', 'P'],
      [e.total, e.byes, e.lb, e.wd, e.nb, e.p],
      ['Total', 'Runs', 'Wickets', 'Overs'],
      [i.team, i.runs, i.wickets, Number(i.overs)],
      [],
      ...bowl,
      ...(falls.length > 1
        ? [[], ...falls.map((row, j) => (j ? [row[0], row[1], Number(row[2])] : row))]
        : []),
    ])
  })
  return wb.xlsx.writeBuffer()
}
export async function draw(c, image = false) {
  const pdf = image ? null : new (await import('jspdf')).jsPDF({ unit: 'pt', format: 'a4' })
  const canvas = image ? document.createElement('canvas') : null
  const h = 16,
    blocks = c.innings.map((i) => ({ i, rows: tables(i).filter((t) => t.length > 1) }))
  const length = (b) => h * (b.rows.reduce((n, r) => n + r.length, 0) + 5)
  const height = 110 + blocks.reduce((s, b) => s + length(b), 0)
  let ctx
  if (image) {
    canvas.width = 1500
    canvas.height = Math.ceil(height * 2.5)
    ctx = canvas.getContext('2d')
    ctx.scale(2.5, 2.5)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 600, height)
  }
  let y = 28
  function band(dark = false) {
    if (image) {
      ctx.fillStyle = dark ? '#133551' : '#e9f0f4'
      ctx.fillRect(22, y - 12, 551, h)
    } else pdf.setFillColor(dark ? 40 : 230).rect(22, y - 12, 551, h, 'F')
  }
  function text(
    value,
    x = 28,
    width = 530,
    size = 10,
    bold = false,
    inverse = false,
    right = false,
  ) {
    const t = String(value ?? '—')
    if (image) {
      ctx.fillStyle = inverse ? 'white' : '#132a42'
      ctx.font = (bold ? 'bold ' : '') + size + 'px Arial'
      ctx.textAlign = right ? 'right' : 'left'
      ctx.fillText(t, x, y, width)
    } else {
      pdf
        .setTextColor(inverse ? 255 : 24)
        .setFont('helvetica', bold ? 'bold' : 'normal')
        .setFontSize(size)
      pdf.setFontSize(Math.min(size, (size * width) / Math.max(1, pdf.getTextWidth(t))))
      pdf.text(t, x, y, { align: right ? 'right' : 'left' })
    }
  }
  function header() {
    text('AUCTION NEXUS    /    SCORECARD', 28, 220, 10, true)
    text(meta(c), 567, 310, 10, true, false, true)
    y += 24
    text(title(c), 28, 540, 18, true)
    y += 18
    text(c.result, 28, 540, 12)
    y += 24
  }
  header()
  for (const block of blocks) {
    const { i, rows } = block
    if (pdf && y + length(block) > 818 && y > 100) {
      pdf.addPage()
      y = 28
      header()
    }
    band(true)
    text(i.team, 28, 385, 12, true, true)
    text(score(i), 567, 140, 12, true, true, true)
    y += h
    rows.forEach((t, k) => {
      const xs = [
        [28, 145, 357, 400, 445, 492, 566],
        [28, 235, 315, 392, 470, 566],
        [28, 350, 566],
      ][k]
      t.forEach((row, j) => {
        if (pdf && y > 816) {
          pdf.addPage()
          y = 28
          header()
        }
        if (!j) band()
        row.forEach((v, n) =>
          text(
            j && n === row.length - 1 && k < 2 && v != null ? v.toFixed(2) : v,
            xs[n],
            n === 0 ? xs[1] - 36 : k === 0 && n === 1 ? 178 : n === row.length - 1 ? 66 : 38,
            11,
            !j || n === 0,
            false,
            n > 0 && !(k === 0 && n === 1),
          ),
        )
        y += h
      })
      if (!k) {
        text(extras(i.extras), 28, 355, 10, true)
        text('Total   ' + score(i), 567, 170, 11, true, false, true)
        y += h
      }
    })
    y += 30
  }
  return image ? new Promise((resolve) => canvas.toBlob(resolve, 'image/png')) : pdf.output('blob')
}
export async function download(c, fmt) {
  if (fmt === 'Print') {
    window.print()
    return
  }
  const excel = fmt === 'Excel'
  const blob = excel
    ? new Blob([await workbook(c)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    : await draw(c, fmt === 'PNG')
  save(blob, filename(c) + '.' + (excel ? 'xlsx' : fmt.toLowerCase()))
}
