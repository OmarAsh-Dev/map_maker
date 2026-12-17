import type { Tool } from '../../stores/drawingStore'

/** The drawing tools in toolbar order, with their keys. The toolbar and the controls guide both use this. */
export const TOOL_KEYS: { tool: Tool; label: string; key: string }[] = [
  { tool: 'select', label: 'Select', key: 'v' },
  { tool: 'text', label: 'Text', key: 't' },
  { tool: 'curvedText', label: 'Curved text', key: 'k' },
  { tool: 'pin', label: 'Marker', key: 'p' },
  { tool: 'line', label: 'Pen (line)', key: 'l' },
  { tool: 'polygon', label: 'Polygon', key: 'g' },
  { tool: 'rectangle', label: 'Rectangle', key: 'r' },
  { tool: 'circle', label: 'Circle', key: 'c' },
  { tool: 'route', label: 'Route', key: 'u' },
]

export type ToolGroupId = 'select' | 'text' | 'marker' | 'pen' | 'shape'

/** The toolbar slots: each shows one tool of its group, and the rest are in its menu. */
export const TOOL_GROUPS: { id: ToolGroupId; label: string; tools: Tool[] }[] = [
  { id: 'select', label: 'Select', tools: ['select'] },
  { id: 'text', label: 'Text', tools: ['text', 'curvedText'] },
  { id: 'marker', label: 'Marker', tools: ['pin'] },
  { id: 'pen', label: 'Pen', tools: ['line', 'route'] },
  { id: 'shape', label: 'Shape', tools: ['rectangle', 'circle', 'polygon'] },
]

export interface ControlItem {
  keys: string
  action: string
}

const FINISH = { keys: 'Double-click, click the last point again, or Enter', action: 'Finish' }
const POINTS = [
  { keys: 'Click', action: 'Add a point' },
  FINISH,
  { keys: 'Backspace', action: 'Remove the last point' },
  { keys: 'Esc', action: 'Cancel' },
]

const TOOL_CONTROLS: Record<Tool, ControlItem[]> = {
  select: [
    { keys: 'Click a drawing', action: 'Select it' },
    { keys: 'Drag the selected drawing', action: 'Move it' },
    { keys: 'Drag a point', action: 'Move that point (a route re-routes)' },
    { keys: 'Drag a + between points', action: 'Add a point there' },
    { keys: 'Alt+click a point', action: 'Remove that point' },
    { keys: 'Drag a corner or side', action: 'Resize a rectangle or circle' },
    { keys: 'Delete or Backspace', action: 'Delete the selected drawing' },
  ],
  text: [
    { keys: 'Click the map', action: 'Place text, then type it' },
    { keys: 'Enter', action: 'Done' },
    { keys: 'Shift+Enter', action: 'New line' },
    { keys: 'Esc', action: 'Cancel' },
  ],
  curvedText: [
    { keys: 'Click', action: 'Add a point to the curve' },
    FINISH,
    { keys: 'Then type and press Enter', action: 'The words follow the curve' },
    { keys: 'Esc', action: 'Cancel' },
  ],
  pin: [{ keys: 'Click the map', action: 'Place a pin' }],
  line: POINTS,
  polygon: [...POINTS, { keys: 'Click the first point', action: 'Close the area' }],
  rectangle: [
    { keys: 'Drag', action: 'Draw a rectangle' },
    { keys: 'Shift while dragging', action: 'Make it a square' },
    { keys: 'Alt while dragging', action: 'Draw from the centre' },
  ],
  circle: [
    { keys: 'Drag', action: 'Draw an ellipse' },
    { keys: 'Shift while dragging', action: 'Make it a circle' },
    { keys: 'Alt while dragging', action: 'Draw from the centre' },
  ],
  route: [
    { keys: 'Click', action: 'Add a stop; the route follows the roads' },
    FINISH,
    { keys: 'Backspace', action: 'Remove the last stop' },
    { keys: 'Esc', action: 'Cancel' },
  ],
}

export interface ControlSection {
  title: string
  items: ControlItem[]
}

export const CONTROL_SECTIONS: ControlSection[] = [
  ...TOOL_KEYS.map(({ tool, label, key }) => ({ title: `${label} (${key.toUpperCase()})`, items: TOOL_CONTROLS[tool] })),
  {
    title: 'Everywhere',
    items: [
      { keys: 'Ctrl+Z', action: 'Undo' },
      { keys: 'Ctrl+Y or Ctrl+Shift+Z', action: 'Redo' },
      { keys: 'Esc', action: 'Back to Select' },
      { keys: '?', action: 'Show these controls' },
    ],
  },
  {
    title: 'Export area',
    items: [
      { keys: 'Drag', action: 'Draw the export area' },
      { keys: 'Shift while dragging', action: 'Keep the aspect ratio' },
      { keys: 'Alt while dragging', action: 'Draw from the centre' },
      { keys: 'Space while dragging', action: 'Move the area' },
      { keys: 'Esc', action: 'Cancel' },
    ],
  },
]
