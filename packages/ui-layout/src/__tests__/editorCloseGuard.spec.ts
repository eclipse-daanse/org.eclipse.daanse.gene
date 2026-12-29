/**
 * A tab closes once every guard agrees (K5) - synchronously when all say yes
 * at once, after the answer when one asks first; `force` skips them.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { useLayoutState } from '../composables/useLayoutState'

const Leer = { render: () => null }

describe('Editor close guards', () => {
  let layout: ReturnType<typeof useLayoutState>
  const stops: Array<() => void> = []
  const ids = () => layout.state.editorTabs.map(t => t.id)

  beforeEach(() => {
    layout = useLayoutState()
    layout.clearAll()
    for (const id of ['a', 'b']) layout.openEditor({ id, title: id, component: Leer })
  })
  afterEach(() => { for (const stop of stops.splice(0)) stop() })

  it('without guards or with all agreeing it closes at once', () => {
    layout.closeEditor('a')
    expect(ids()).toEqual(['b'])
    stops.push(layout.onBeforeEditorClose(() => true))
    layout.closeEditor('b')
    expect(ids()).toEqual([])
  })

  it('a guard saying no keeps the tab', () => {
    const closed: string[] = []
    stops.push(layout.onEditorClosed(id => closed.push(id)))
    stops.push(layout.onBeforeEditorClose(id => id !== 'a'))
    layout.closeEditor('a')
    expect(ids()).toEqual(['a', 'b'])
    expect(closed).toEqual([])
  })

  it('a guard that asks first: closes after yes, stays after no', async () => {
    let answer = false
    stops.push(layout.onBeforeEditorClose(() => Promise.resolve(answer)))
    await layout.closeEditor('a')
    expect(ids()).toEqual(['a', 'b'])
    answer = true
    await layout.closeEditor('a')
    expect(ids()).toEqual(['b'])
  })

  it('force skips the guards', () => {
    stops.push(layout.onBeforeEditorClose(() => false))
    layout.closeEditor('a', { force: true })
    expect(ids()).toEqual(['b'])
  })
})
