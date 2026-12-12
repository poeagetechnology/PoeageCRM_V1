import { Button } from '@/components/ui'

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  if (!message) return null
  return (
    <div role="alert" className="card p-4 flex items-center justify-between gap-3 text-sm text-danger">
      <span>Could not load: {message}</span>
      <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button>
    </div>
  )
}
