import { describe, expect, it } from 'vitest'
import { createHistory, recordChange, redo, undo } from './history'

const equal = (a: string, b: string) => a === b

describe('history', () => {
  it('groups one editing session and removes a change when it returns to its original value', () => {
    let state = createHistory('Original')
    state = recordChange(state, 'O', '文字を編集', equal, 'session-1')
    state = recordChange(state, 'Other', '文字を編集', equal, 'session-1')
    expect(state.past).toHaveLength(1)
    expect(undo(state).present).toBe('Original')
    state = recordChange(state, 'Original', '文字を編集', equal, 'session-1')
    expect(state.past).toHaveLength(0)
  })

  it('undoes and redoes separate changes in order and clears redo on a new change', () => {
    let state = createHistory('a')
    state = recordChange(state, 'b', '文字を編集', equal)
    state = recordChange(state, 'c', '文字を編集', equal)
    state = undo(state)
    expect(state.present).toBe('b')
    expect(redo(state).present).toBe('c')
    state = recordChange(state, 'd', '文字を編集', equal)
    expect(redo(state).present).toBe('d')
    expect(undo(undo(state)).present).toBe('a')
  })
})
