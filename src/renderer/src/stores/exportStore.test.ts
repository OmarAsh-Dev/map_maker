import { beforeEach, describe, expect, it } from 'vitest'
import { adjustBoundsToRatio } from '../lib/chunkPlan'
import type { CropBounds } from '../lib/chunkPlan'
import { effectiveCropZoom, useExportStore } from './exportStore'

const SQUARE: CropBounds = { west: -0.05, south: 51.49, east: 0.05, north: 51.55 }

describe('exportStore crop bounds and aspect lock', () => {
  beforeEach(() => {
    useExportStore.setState({
      aspectRatio: 'free',
      cropBounds: null,
      cropMode: false,
      dialogOpen: false,
    })
  })

  it('stores free-ratio crop bounds as dragged', () => {
    useExportStore.getState().setCropBounds(SQUARE)
    expect(useExportStore.getState().cropBounds).toEqual(SQUARE)
  })

  it('re-applies a locked aspect ratio when a new crop is dragged', () => {
    useExportStore.getState().setAspectRatio('16:9')
    useExportStore.getState().setCropBounds(SQUARE)
    expect(useExportStore.getState().cropBounds).toEqual(
      adjustBoundsToRatio(SQUARE, 16 / 9)
    )
  })

  it('leaves null bounds alone while a ratio is locked', () => {
    useExportStore.getState().setAspectRatio('1:1')
    useExportStore.getState().setCropBounds(null)
    expect(useExportStore.getState().cropBounds).toBeNull()
  })
})

it('uses the extra export detail while keeping the saved reference for reopened areas', () => {
  const state = { mapInstance: null, cropZoom: 12, areaReferenceZoom: null }
  expect(effectiveCropZoom(state, 2)).toBe(14)
  expect(effectiveCropZoom({ ...state, areaReferenceZoom: 15 }, 2)).toBe(15)
})
