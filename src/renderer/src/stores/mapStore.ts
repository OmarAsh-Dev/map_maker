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
  /** Bumped on every basemap pick so the map reloads even when the URL is unchanged. */
  basemapRevision: number
  /** True while the map shows a loaded preset rather than the selected basemap's style. */
  presetActive: boolean
  selectedCategoryId: string | null
  labelsHidden: boolean
  strokesHidden: boolean
  styleLoaded(style: StyleSpecification, layerMap?: LayerMap, basemapUrl?: string): void
  presetLoaded(style: StyleSpecification): void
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
  basemapRevision: 0,
  presetActive: false,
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
      ...(basemapUrl !== undefined && { basemapUrl, selectedCategoryId: null, presetActive: false }),
    })
  },
  presetLoaded: (style) => {
    get().styleLoaded(style)
    set({ presetActive: true })
  },
  selectCategory: (id) => set({ selectedCategoryId: id }),
  patchCategory: (categoryId, patch) => {
    const { style, layerMap } = get()
    if (!style) return
    set({ style: applyCategoryPatch(style, layerMap, categoryId, patch) })
  },
  setBasemap: (url, layerMap) =>
    set(({ basemapRevision }) => ({
      basemapUrl: url,
      basemapRevision: basemapRevision + 1,
      presetActive: false,
      layerMap,
      style: null,
      selectedCategoryId: null,
      labelsHidden: false,
      strokesHidden: false,
    })),
  setLabelsHidden: (hidden) => {
    const { style } = get()
    if (style) set({ style: withLabelsHidden(style, hidden), labelsHidden: hidden })
  },
  setStrokesHidden: (hidden) => {
    const { style } = get()
    if (style) set({ style: withStrokesHidden(style, hidden), strokesHidden: hidden })
  },
}))
