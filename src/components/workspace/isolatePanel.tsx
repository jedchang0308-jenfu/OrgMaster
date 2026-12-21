import { memo, useLayoutEffect, useMemo, type ComponentType } from 'react'

function sameValue(key: string, a: unknown, b: unknown) {
  if (Object.is(a, b)) return true
  // These two selection records are freshly constructed { kind, id } pairs.
  if ((key === 'selection' || key === 'directorySelection') && a && b && typeof a === 'object' && typeof b === 'object' &&
      'kind' in a && 'id' in a && 'kind' in b && 'id' in b) return a.kind === b.kind && a.id === b.id
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => item === b[i])
  return false
}

// Each panel observes its data and the presence of every available action.
// Parent event closures can change on every keystroke. Keep their latest
// committed implementation local to this instance and its entity scope.
export function isolatePanel<P extends object>(View: ComponentType<P>, scope: (props: P) => string | null, direct: (keyof P)[] = []) {
  const Body = memo(View, (before, after) => {
    const keys = Object.keys(before) as (keyof P)[]
    return keys.length === Object.keys(after).length && keys.every(key =>
      Object.prototype.hasOwnProperty.call(after, key) && sameValue(String(key), before[key], after[key]))
  })
  return function Panel(props: P) {
    const entity = scope(props)
    const events = useMemo(() => {
      const state = { current: props }
      const actions = new Map<string, (...args: unknown[]) => unknown>()
      return { state, actions }
    }, [entity])
    useLayoutEffect(() => { events.state.current = props })
    const inputs = { ...props }
    for (const name of Object.keys(props)) {
      if (direct.includes(name as keyof P) || !/^on[A-Z]/.test(name) || typeof props[name as keyof P] !== 'function') continue
      let handler = events.actions.get(name)
      if (!handler) {
        handler = (...args) => {
          const action = events.state.current[name as keyof P]
          if (typeof action === 'function') return action(...args)
        }
        events.actions.set(name, handler)
      }
      Object.assign(inputs, { [name]: handler })
    }
    return <Body {...inputs} />
  }
}
