import { beforeEach, describe, expect, it } from 'vitest'
import { useDrawingStore } from './drawingStore'
import { lineDrawing, pinDrawing } from '../lib/drawings/testFactories'
import { DEFAULT_STROKE_STYLE } from '../lib/drawings/model'

const s = () => useDrawingStore.getState()

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
})

describe('drawing store', () => {
  it('adds new drawings on top and selects them', () => {
    s().add(pinDrawing({ id: 'a' }))
    s().add(pinDrawing({ id: 'b' }))
    expect(s().drawings.map((d) => d.id)).toEqual(['b', 'a'])
    expect(s().selectedId).toBe('b')
  })

  it('records one undo step per gesture', () => {
    s().add(lineDrawing({ id: 'a', points: [[0, 0], [1, 1]] }))
    s().checkpoint()
    for (let i = 1; i <= 5; i++) s().update('a', { points: [[i, 0], [1, 1]] }, { transient: true })
    s().undo()
    expect(s().drawings[0]).toMatchObject({ points: [[0, 0], [1, 1]] })
    s().undo()
    expect(s().drawings).toHaveLength(0)
    s().redo()
    s().redo()
    expect(s().drawings[0]).toMatchObject({ points: [[5, 0], [1, 1]] })
  })

  it('records an undo step for a plain update', () => {
    s().add(lineDrawing({ id: 'a' }))
    s().update('a', { name: 'Main street', named: true })
    s().undo()
    expect(s().drawings[0].name).toBe('Line 1')
  })

  it('keeps at most 100 undo steps', () => {
    for (let i = 0; i < 120; i++) s().add(pinDrawing({ id: `p${i}` }))
    expect(s().past).toHaveLength(100)
  })

  it('drops the selection when undo removes the selected drawing', () => {
    s().add(pinDrawing({ id: 'p' }))
    s().undo()
    expect(s().selectedId).toBeNull()
  })

  it('switches the sidebar to Draw on tool pick or selection', () => {
    s().setSidebarTab('style')
    s().setTool('line')
    expect(s().sidebarTab).toBe('draw')
    s().setSidebarTab('style')
    s().setTool('select')
    expect(s().sidebarTab).toBe('style')
    s().add(pinDrawing({ id: 'p' }))
    s().setSidebarTab('style')
    s().select('p')
    expect(s().sidebarTab).toBe('draw')
  })

  it('clears the selection when a drawing tool is picked', () => {
    s().add(pinDrawing({ id: 'p' }))
    s().setTool('line')
    expect(s().selectedId).toBeNull()
  })

  it('remembers the last style per kind', () => {
    const style = { ...DEFAULT_STROKE_STYLE, color: '#00ff00' }
    s().add(lineDrawing({ id: 'a', style }))
    expect(s().lastStyles.line).toEqual(style)
    s().update('a', { style: { ...style, width: 9 } })
    expect(s().lastStyles.line).toMatchObject({ width: 9 })
  })

  it('tracks unsaved changes and clears history on replaceAll', () => {
    s().add(pinDrawing({ id: 'p' }))
    expect(s().isDirty()).toBe(true)
    s().markSaved()
    expect(s().isDirty()).toBe(false)
    s().replaceAll([lineDrawing({ id: 'l' })])
    expect(s().past).toEqual([])
    expect(s().future).toEqual([])
    expect(s().selectedId).toBeNull()
    expect(s().isDirty()).toBe(false)
  })

  it('moves and removes drawings', () => {
    s().add(pinDrawing({ id: 'a' }))
    s().add(pinDrawing({ id: 'b' }))
    s().move('a', 0)
    expect(s().drawings.map((d) => d.id)).toEqual(['a', 'b'])
    s().remove('a')
    expect(s().drawings.map((d) => d.id)).toEqual(['b'])
    s().undo()
    expect(s().drawings.map((d) => d.id)).toEqual(['a', 'b'])
  })
  it('keeps edits made during a save unsaved', () => {
    const store = useDrawingStore.getState()
    store.add(pinDrawing({ id: 'a' }))
    const saving = useDrawingStore.getState().revision
    useDrawingStore.getState().add(pinDrawing({ id: 'b' }))
    useDrawingStore.getState().markSaved(saving)
    expect(useDrawingStore.getState().isDirty()).toBe(true)
  })
})
