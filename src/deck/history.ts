export interface Change<T> {
  before: T
  after: T
  label: string
  group?: string
}

export interface History<T> {
  present: T
  past: Change<T>[]
  future: Change<T>[]
}

export function createHistory<T>(present: T): History<T> {
  return { present, past: [], future: [] }
}

// The state type is intentionally generic so text, formatting and page changes can
// share one ordered history as the document model grows.
export function recordChange<T>(history: History<T>, after: T, label: string, equals: (a: T, b: T) => boolean, group?: string): History<T> {
  if (equals(history.present, after)) return history
  const last = history.past.at(-1)
  if (group && last?.group === group && history.future.length === 0) {
    const past = history.past.slice(0, -1)
    if (!equals(last.before, after)) past.push({ ...last, after })
    return { present: after, past, future: [] }
  }
  return { present: after, past: [...history.past, { before: history.present, after, label, group }], future: [] }
}

export function undo<T>(history: History<T>): History<T> {
  const change = history.past.at(-1)
  if (!change) return history
  return { present: change.before, past: history.past.slice(0, -1), future: [change, ...history.future] }
}

export function redo<T>(history: History<T>): History<T> {
  const [change, ...future] = history.future
  if (!change) return history
  return { present: change.after, past: [...history.past, change], future }
}
