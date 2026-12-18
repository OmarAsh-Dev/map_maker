import { beforeEach, describe, expect, it } from 'vitest'
import { adjustBoundsToRatio } from '../lib/chunkPlan'
import type { CropBounds } from '../lib/chunkPlan'
import { effectiveCropZoom, resolveAeDeliverySize, useExportStore } from './exportStore'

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

describe('After Effects export store settings', () => {
  it('defaults delivery size to 1080x1920 on portrait crops and 1920x1080 on landscape until touched', () => {
    const base = {
      aeDeliveryPreset: '1080p' as const,
      aeDeliveryCustomWidth: 1920,
      aeDeliveryCustomHeight: 1080,
      aeDeliveryTouched: false,
    }
    expect(resolveAeDeliverySize(base, 2000, 4000)).toEqual({ width: 1080, height: 1920 })
    expect(resolveAeDeliverySize(base, 4000, 2000)).toEqual({ width: 1920, height: 1080 })
    expect(resolveAeDeliverySize({ ...base, aeDeliveryTouched: true }, 2000, 4000)).toEqual({ width: 1920, height: 1080 })
    expect(resolveAeDeliverySize({ ...base, aeDeliveryPreset: '4k-uhd', aeDeliveryTouched: true }, 2000, 4000))
      .toEqual({ width: 3840, height: 2160 })
    expect(resolveAeDeliverySize({ ...base, aeDeliveryPreset: 'same-as-map', aeDeliveryTouched: true }, 2400, 1600))
      .toEqual({ width: 2400, height: 1600 })
    expect(resolveAeDeliverySize({
      ...base,
      aeDeliveryPreset: 'custom',
      aeDeliveryCustomWidth: 2560,
      aeDeliveryCustomHeight: 1440,
      aeDeliveryTouched: true,
    }, 2000, 4000)).toEqual({ width: 2560, height: 1440 })
  })

  it('keeps mode and container synchronized when setFormat is called', () => {
    useExportStore.getState().setFormat('after-effects')
    expect(useExportStore.getState().mode).toBe('layered')
    expect(useExportStore.getState().container).toBe('after-effects')
    useExportStore.getState().setFormat('png')
    expect(useExportStore.getState().mode).toBe('flat')
  })

  it('defaults aeInclude.drawings to true and updates it via setAeInclude', () => {
    expect(useExportStore.getState().aeInclude.drawings).toBe(true)
    useExportStore.getState().setAeInclude({ drawings: false })
    expect(useExportStore.getState().aeInclude.drawings).toBe(false)
    useExportStore.getState().setAeInclude({ drawings: true })
    expect(useExportStore.getState().aeInclude.drawings).toBe(true)
  })
})
