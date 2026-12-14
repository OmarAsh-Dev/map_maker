// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { isTypingTarget } from './keys'

function input(type: string): HTMLInputElement {
  const element = document.createElement('input')
  element.type = type
  return element
}

describe('isTypingTarget', () => {
  it('counts text boxes, text areas and selects as typing', () => {
    expect(isTypingTarget(input('text'))).toBe(true)
    expect(isTypingTarget(input('search'))).toBe(true)
    expect(isTypingTarget(input('number'))).toBe(true)
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true)
    expect(isTypingTarget(document.createElement('select'))).toBe(true)
  })

  it('lets shortcuts through from sliders, checkboxes, radios, colour pickers and buttons', () => {
    for (const type of ['range', 'checkbox', 'radio', 'color', 'button']) {
      expect(isTypingTarget(input(type))).toBe(false)
    }
  })
})
