import { useState, type FormEvent } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Button, LoadingSpinner } from '@/components/ui'
import { api, ApiError } from '@/lib/api'

const FIELDS: [string, string, string, boolean][] = [
  ['name', 'Your name', 'text', true], ['company', 'Company', 'text', true], ['email', 'Email', 'email', false], ['phone', 'Phone', 'tel', false],
]

/** Public page: no sign-in, and it only ever calls the public endpoints. */
export function PublicLandingPage() {
  const { publicId = '' } = useParams()
  const [params] = useSearchParams()
  const page = useQuery<any, ApiError>({ queryKey: ['public-page', publicId], queryFn: () => api.publicGet(`/public/pages/${publicId}`), retry: false })
  const [values, setValues] = useState<Record<string, string>>({})
  const [consent, setConsent] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')
  const [submissionId] = useState(() => crypto.randomUUID())

  if (page.isLoading) return <LoadingSpinner />
  if (!page.data) return <main className="min-h-screen flex items-center justify-center p-4 text-theme">This page is not available.</main>

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setState('sending')
    setError('')
    try {
      const utm = Object.fromEntries([...params].filter(([k]) => k.startsWith('utm_')))
      await api.publicPost(`/intake/forms/${page.data.formId}`, {
        ...Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim())),
        submissionId, utm, ...(page.data.consentText ? { consent: { accepted: consent, channels: ['email'] } } : {}),
      })
      setState('sent')
    } catch (e) {
      setState('idle')
      setError(e instanceof ApiError ? Object.values(e.fields)[0] ?? e.message : 'Something went wrong. Please try again.')
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <div className="card w-full max-w-lg p-6">
        <h1 className="font-display text-2xl font-bold text-theme">{page.data.headline}</h1>
        <p className="mt-2 whitespace-pre-wrap text-sm text-theme-muted">{page.data.body}</p>
        {state === 'sent' ? <p role="status" className="mt-4 text-success">Thank you. We have received your enquiry.</p> : (
          <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
            {FIELDS.map(([key, label, type, required]) => (
              <label key={key} className="flex flex-col"><span className="label">{label}</span>
                <input className="input" type={type} required={required} value={values[key] ?? ''} onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
              </label>
            ))}
            <label className="flex flex-col"><span className="label">Message</span><textarea className="input" rows={3} value={values.message ?? ''} onChange={(e) => setValues({ ...values, message: e.target.value })} /></label>
            {/* Honeypot: hidden from people, filled by simple bots. */}
            <input tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px]" value={values.faxNumber ?? ''} onChange={(e) => setValues({ ...values, faxNumber: e.target.value })} />
            {page.data.consentText && <label className="flex gap-2 text-sm text-theme"><input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} />{page.data.consentText}</label>}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <Button type="submit" loading={state === 'sending'}>{page.data.buttonLabel}</Button>
          </form>
        )}
      </div>
    </main>
  )
}
