import type { StyleSpecification } from 'maplibre-gl'
import { create } from 'zustand'
import type { StoreApi, UseBoundStore } from 'zustand'
import { applyCategoryPatch, areLabelsHidden, areStrokesHidden, withLabelsHidden, withStrokesHidden } from '../lib/styleMap'
import type { CategoryPatch, LayerMap } from '../lib/styleMap'
import { buildLayerMapFromStyle, prepareEditableStyle } from '../lib/layerMapBuilder'
import { DEFAULT_STYLE_URL } from '../lib/mapSettings'

export { DEFAULT_STYLE_URL } from '../lib/mapSettings'

export interface MapStore {
  style: StyleSpecification | null
  layerMap: LayerMap
  basemapUrl: string
  selectedCategoryId: string | null
  labelsHidden: boolean
  strokesHidden: boolean
  styleLoaded(style: StyleSpecification, layerMap?: LayerMap, basemapUrl?: string): void
  selectCategory(id: string | null): void
  patchCategory(categoryId: string, patch: CategoryPatch): void
  setBasemap(url: string, layerMap: LayerMap): void
  setLabelsHidden(hidden: boolean): void
  setStrokesHidden(hidden: boolean): void
}

export const useMapStore: UseBoundStore<StoreApi<MapStore>> = create<MapStore>()((set, get) => ({
  style: null,
  layerMap: {},
  basemapUrl: DEFAULT_STYLE_URL,
  selectedCategoryId: null,
  labelsHidden: false,
  strokesHidden: false,
  styleLoaded: (style, layerMap, basemapUrl) => {
    const editable = layerMap ? style : prepareEditableStyle(style)
    set({
      style: editable,
      layerMap: layerMap ?? buildLayerMapFromStyle(editable),
      labelsHidden: areLabelsHidden(editable),
      strokesHidden: areStrokesHidden(editable),
      ...(basemapUrl !== undefined && { basemapUrl, selectedCategoryId: null }),
    })
  },
  selectCategory: (id) => set({ selectedCategoryId: id }),
  patchCategory: (categoryId, patch) => {
    const { style, layerMap } = get()
    if (!style) return
    set({ style: applyCategoryPatch(style, layerMap, categoryId, patch) })
  },
  setBasemap: (url, layerMap) =>
    set({ basemapUrl: url, layerMap, style: null, selectedCategoryId: null, labelsHidden: false, strokesHidden: false }),
  setLabelsHidden: (hidden) => {
    const { style } = get()
    if (style) set({ style: withLabelsHidden(style, hidden), labelsHidden: hidden })
  },
  setStrokesHidden: (hidden) => {
    const { style } = get()
    if (style) set({ style: withStrokesHidden(style, hidden), strokesHidden: hidden })
  },
}))
