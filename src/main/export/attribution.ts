import sharp from 'sharp'

export function renderAttributionPng(
  width: number,
  height: number,
  text: string
): Promise<Buffer> {
  let fontSize = Math.max(12, Math.round(width / 150))
  let lines = wrapLines(text, width, fontSize)
  while (fontSize > 1 && lines.length * Math.ceil(fontSize * 1.25) + fontSize > height) {
    fontSize--
    lines = wrapLines(text, width, fontSize)
  }
  const margin = Math.max(4, Math.round(fontSize / 2))
  const strokeWidth = Math.max(1, Math.round(fontSize / 6))
  const lineHeight = Math.ceil(fontSize * 1.25)
  const firstLine = height - margin - (lines.length - 1) * lineHeight

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<text text-anchor="end"`,
    `font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}"`,
    `fill="#ffffff" stroke="#000000" stroke-width="${strokeWidth}"`,
    `stroke-linejoin="round" paint-order="stroke">`,
    ...lines.map((line, index) =>
      `<tspan x="${width - margin}" y="${firstLine + index * lineHeight}">${escapeXml(line)}</tspan>`),
    `</text>`,
    `</svg>`,
  ].join(' ')

  return sharp(Buffer.from(svg), { limitInputPixels: false }).png().toBuffer()
}

function wrapLines(text: string, width: number, fontSize: number): string[] {
  const capacity = Math.max(1, Math.floor((width - Math.max(8, fontSize)) / (fontSize * 0.68)))
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = []
    let remaining = paragraph.trim()
    while (remaining.length > capacity) {
      const space = remaining.lastIndexOf(' ', capacity)
      const end = space > 0 ? space : capacity
      lines.push(remaining.slice(0, end))
      remaining = remaining.slice(end).trimStart()
    }
    lines.push(remaining)
    return lines
  })
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
