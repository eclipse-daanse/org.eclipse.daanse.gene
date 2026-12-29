/**
 * Two panes side by side or one above the other, with a divider to drag:
 * the glossary beside the context view, the diagram beside the structure.
 * Orientation and the second pane's share are kept per browser.
 */
import { ref, watch, type Ref } from 'tsm:vue'

export type SplitOrientation = 'row' | 'column'

export interface SplitPane {
  orientation: Ref<SplitOrientation>
  /** Share of the second pane in percent */
  share: Ref<number>
  /** Pointer down on the divider; `container` is the element the panes fill */
  startDrag: (event: PointerEvent, container: HTMLElement | null) => void
}

export function useSplitPane(storageKey: string, defaults: { orientation?: SplitOrientation; share?: number } = {}): SplitPane {
  let saved: { orientation?: string; share?: number } = {}
  try { saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') ?? {} } catch { /* no storage - defaults */ }
  const orientation = ref<SplitOrientation>(saved.orientation === 'column' || saved.orientation === 'row' ? saved.orientation : defaults.orientation ?? 'row')
  const share = ref(Number(saved.share) || defaults.share || 40)

  watch([orientation, share], () => {
    try { localStorage.setItem(storageKey, JSON.stringify({ orientation: orientation.value, share: share.value })) } catch { /* no storage */ }
  })

  function startDrag(event: PointerEvent, container: HTMLElement | null): void {
    if (!container) return
    event.preventDefault()
    const box = container.getBoundingClientRect()
    const move = (e: PointerEvent) => {
      const rest = orientation.value === 'row'
        ? (box.right - e.clientX) / box.width
        : (box.bottom - e.clientY) / box.height
      share.value = Math.round(Math.min(85, Math.max(15, rest * 100)))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return { orientation, share, startDrag }
}
