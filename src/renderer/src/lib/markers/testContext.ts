import type { DrawOptions, MarkerContext } from './render'

export interface RecordedState {
  fillStyle: string | CanvasGradient
  strokeStyle: string
  lineWidth: number
  font: string
  globalAlpha: number
  shadowColor: string
  shadowBlur: number
  shadowOffsetY: number
  textAlign: CanvasTextAlign
  textBaseline: CanvasTextBaseline
  letterSpacing: string
  direction: CanvasDirection
  lineCap: CanvasLineCap
  lineJoin: CanvasLineJoin
}

export interface RecordedCall {
  name: string
  args: unknown[]
  state: RecordedState
}

export type RecordingContext = MarkerContext & { calls: RecordedCall[] }

function parsePx(value: string, fallback: number): number {
  const m = value.match(/(-?\d+(?:\.\d+)?)px/)
  return m ? Number(m[1]) : fallback
}

export function recordingContext(): RecordingContext {
  const calls: RecordedCall[] = []
  const stack: RecordedState[] = []

  const snapshot = (): RecordedState => ({
    fillStyle: ctx.fillStyle,
    strokeStyle: ctx.strokeStyle,
    lineWidth: ctx.lineWidth,
    font: ctx.font,
    globalAlpha: ctx.globalAlpha,
    shadowColor: ctx.shadowColor,
    shadowBlur: ctx.shadowBlur,
    shadowOffsetY: ctx.shadowOffsetY,
    textAlign: ctx.textAlign,
    textBaseline: ctx.textBaseline,
    letterSpacing: ctx.letterSpacing,
    direction: ctx.direction,
    lineCap: ctx.lineCap,
    lineJoin: ctx.lineJoin,
  })

  const record = (name: string) => (...args: unknown[]) => {
    calls.push({ name, args, state: snapshot() })
  }

  const ctx: RecordingContext = {
    calls,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '14px "Segoe UI"',
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetY: 0,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    letterSpacing: '0px',
    direction: 'inherit',
    lineCap: 'butt',
    lineJoin: 'miter',
    save() {
      stack.push(snapshot())
      calls.push({ name: 'save', args: [], state: snapshot() })
    },
    restore() {
      const prev = stack.pop()
      if (prev) Object.assign(ctx, prev)
      calls.push({ name: 'restore', args: [], state: snapshot() })
    },
    beginPath: record('beginPath'),
    closePath: record('closePath'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    arc: record('arc'),
    arcTo: record('arcTo'),
    bezierCurveTo: record('bezierCurveTo'),
    rect: record('rect'),
    fill: record('fill'),
    stroke: record('stroke'),
    clip: record('clip'),
    fillText: record('fillText'),
    drawImage: record('drawImage'),
    translate: record('translate'),
    scale: record('scale'),
    setLineDash: record('setLineDash'),
    measureText(text: string): TextMetrics {
      const fontSize = parsePx(ctx.font, 14)
      const ls = parsePx(ctx.letterSpacing, 0)
      const width = Math.max(0, text.length * fontSize * 0.6 + Math.max(0, text.length - 1) * ls)
      return { width } as TextMetrics
    },
    createRadialGradient(...args: Parameters<CanvasRenderingContext2D['createRadialGradient']>): CanvasGradient {
      calls.push({ name: 'createRadialGradient', args, state: snapshot() })
      return { addColorStop() {} } as unknown as CanvasGradient
    },
  }

  return ctx
}

export function testOpts(over: Partial<DrawOptions> = {}): DrawOptions & { paths: string[] } {
  const paths: string[] = []
  return {
    scale: 1,
    photos: new Map(),
    drawPath: (_ctx, d) => {
      paths.push(d)
    },
    paths,
    ...over,
  }
}
