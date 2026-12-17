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
  { keys: 'Click', action: 'Add a corner point' },
  { keys: 'Click and drag', action: 'Add a smooth point and pull its curve out' },
  { keys: 'Alt while dragging', action: 'Pull only the outgoing side of the curve' },
  { keys: 'Shift', action: 'Lock the next segment to 45° angles' },
  { keys: 'Alt while placing', action: 'Skip snapping to nearby points' },
  FINISH,
  { keys: 'Backspace', action: 'Remove the last point' },
  { keys: 'Esc', action: 'Cancel' },
]

const TOOL_CONTROLS: Record<Tool, ControlItem[]> = {
  select: [
    { keys: 'Click a drawing', action: 'Select it' },
    { keys: 'Shift+click or Ctrl+click', action: 'Add a drawing to the selection, or remove it' },
    { keys: 'Drag empty map', action: 'Draw a selection box around drawings' },
    { keys: 'Shift or Ctrl while dragging a box', action: 'Add the boxed drawings to the selection' },
    { keys: 'Drag a drawing', action: 'Move it (all selected drawings move together)' },
    { keys: 'Drag a point', action: 'Move that point (a route re-routes)' },
    { keys: 'Drag a curve handle', action: 'Reshape the curve; the other side mirrors it' },
    { keys: 'Alt while dragging a curve handle', action: 'Move only that side of the curve' },
    { keys: 'Double-click a point', action: 'Switch it between corner and smooth' },
    { keys: 'Drag a + between points', action: 'Add a point there' },
    { keys: 'Alt+click a point', action: 'Remove that point' },
    { keys: 'Click a point, then Delete', action: 'Remove that point' },
    { keys: 'Drag a corner or side', action: 'Resize a rectangle or circle' },
    { keys: 'Drag the rotate handle', action: 'Rotate a rectangle, circle or text' },
    { keys: 'Shift while rotating', action: 'Turn in 15° steps' },
    { keys: 'Double-click text', action: 'Edit it on the map' },
    { keys: 'Delete or Backspace', action: 'Delete the selected drawings' },
  ],
  text: [
    { keys: 'Click the map', action: 'Place text, then type it right there' },
    { keys: 'Enter', action: 'Done' },
    { keys: 'Shift+Enter', action: 'New line' },
    { keys: 'Esc', action: 'Cancel' },
  ],
  curvedText: [
    { keys: 'Click', action: 'Add a point to the curve' },
    { keys: 'Click and drag', action: 'Add a smooth point and pull its curve out' },
    FINISH,
    { keys: 'Then type and press Enter', action: 'The words follow the curve' },
    { keys: 'Esc', action: 'Cancel' },
  ],
  pin: [
    { keys: 'Click the map', action: 'Place a marker' },
    { keys: 'Pick a design in the style panel', action: "Change the marker's look" },
    { keys: 'Drag the round handle on the ring', action: 'Change the radius' },
  ],
  line: POINTS,
  polygon: [...POINTS, { keys: 'Click the first point', action: 'Close the area' }],
  rectangle: [
    { keys: 'Drag', action: 'Draw a rectangle' },
    { keys: 'Shift while dragging', action: 'Make it a square' },
    { keys: 'Alt while dragging', action: 'Draw from the centre' },
    { keys: 'Ctrl while dragging', action: 'Skip snapping to nearby points' },
  ],
  circle: [
    { keys: 'Drag', action: 'Draw an ellipse' },
    { keys: 'Shift while dragging', action: 'Make it a circle' },
    { keys: 'Alt while dragging', action: 'Draw from the centre' },
    { keys: 'Ctrl while dragging', action: 'Skip snapping to nearby points' },
  ],
  route: [
    { keys: 'Click', action: 'Add a stop; the route follows the roads' },
    { keys: 'Shift', action: 'Lock the next stop to 45° angles' },
    { keys: 'Alt while placing', action: 'Skip snapping to nearby points' },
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
      { keys: 'Arrow keys', action: 'Nudge the selection 1 px' },
      { keys: 'Shift+arrow keys', action: 'Nudge the selection 10 px' },
      { keys: 'Ctrl+D', action: 'Duplicate the selection' },
      { keys: 'Ctrl+C', action: 'Copy the selection' },
      { keys: 'Ctrl+V', action: 'Paste at the mouse' },
      { keys: 'Middle-drag', action: 'Pan the map' },
      { keys: 'Space+drag', action: 'Pan the map' },
      { keys: 'Right-drag', action: 'Rotate the view' },
      { keys: 'Hold a tool, right-click it, or its arrow', action: 'Open the other tools in that group' },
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
