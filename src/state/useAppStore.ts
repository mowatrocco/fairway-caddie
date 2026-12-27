import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { starterData } from '../data/starterBag'
import { loadAppData, quarantineInvalid, requestPersistence, saveAppData } from '../lib/storage/db'
import type { AppData } from '../types'
import { reducer, type Action } from './reducer'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export interface AppStore {
  ready: boolean
  data: AppData
  dispatch: (a: Action) => void
  saveState: SaveState
  lastSavedAt: string | null
  /** Shown once if saved data could not be read. */
  loadProblem: string | null
  dismissLoadProblem: () => void
  persisted: boolean | null
}

const SAVE_DELAY_MS = 250

export function useAppStore(): AppStore {
  const [data, rawDispatch] = useReducer(reducer, undefined, starterData)
  const [ready, setReady] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null)
  const [loadProblem, setLoadProblem] = useState<string | null>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const dirty = useRef(false)
  /** The newest data not yet on the phone's storage. */
  const unsaved = useRef<AppData | null>(null)
  /** Set when your data couldn't be read at all, so the starter bag never overwrites it. */
  const blocked = useRef(false)

  // Load once on start.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const result = await loadAppData()
        if (cancelled) return
        if (result.status === 'ok') {
          rawDispatch({ type: 'replace', data: result.data })
          setLastSavedAt(result.savedAt)
        } else if (result.status === 'repaired') {
          await quarantineInvalid()
          rawDispatch({ type: 'replace', data: result.data })
          setLoadProblem(
            `Part of your saved data was damaged, so it was left out (${result.lost.join('; ') || 'small details'}). Everything else is here, and a copy of the original was kept.`,
          )
          dirty.current = true
        } else if (result.status === 'invalid') {
          await quarantineInvalid()
          setLoadProblem(
            `Your saved data couldn't be read (${result.reason}). A copy was kept, and the starter bag has been loaded. You can restore a backup in Settings.`,
          )
          dirty.current = true
        } else {
          dirty.current = true // first launch: save the starter bag
        }
      } catch {
        blocked.current = true
        setSaveState('error')
        setLoadProblem("The phone's storage didn't open, so your bag and rounds aren't showing. They haven't been touched. Close the app fully and open it again. Changes made now won't be kept.")
      }
      if (!cancelled) setReady(true)
      setPersisted(await requestPersistence())
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Auto-save shortly after every change, and straight away if the app is being hidden:
  // on the course the phone often goes back in the pocket the moment you've tapped.
  const flush = useCallback(async () => {
    const next = unsaved.current
    if (!next) return
    unsaved.current = null
    try {
      setLastSavedAt(await saveAppData(next))
      if (!unsaved.current) setSaveState('saved')
    } catch {
      unsaved.current ??= next
      setSaveState('error')
    }
  }, [])

  useEffect(() => {
    if (!ready || blocked.current) return
    if (dirty.current) {
      dirty.current = false
      unsaved.current = data
    }
    if (!unsaved.current) return
    setSaveState('saving')
    const t = setTimeout(() => void flush(), SAVE_DELAY_MS)
    return () => clearTimeout(t)
  }, [data, ready, flush])

  useEffect(() => {
    // On hiding: save now. On coming back: retry anything that failed.
    const onVis = () => void flush()
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('pagehide', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pagehide', onVis)
    }
  }, [flush])

  const dispatch = (a: Action) => {
    dirty.current = true
    rawDispatch(a)
  }

  return {
    ready,
    data,
    dispatch,
    saveState,
    lastSavedAt,
    loadProblem,
    dismissLoadProblem: () => setLoadProblem(null),
    persisted,
  }
}
