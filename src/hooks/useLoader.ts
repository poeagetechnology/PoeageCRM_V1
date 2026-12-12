import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '@/lib/errors'

/**
 * Loads page data and keeps the error for display. `loading` is true only until the
 * first result, so reloading after a save does not blank the page.
 */
export function useLoader(load: () => Promise<void>) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const latest = useRef(load)
  latest.current = load

  const reload = useCallback(async () => {
    try {
      await latest.current()
      setError('')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void reload() }, [reload])

  return { loading, error, reload }
}
