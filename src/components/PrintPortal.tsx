// A printable document. It sits off screen (so "Download PDF" can capture it) and,
// when printing, is the only thing on the page. It lives outside the app layout,
// whose fixed height would otherwise clip the printout.
import { createPortal } from 'react-dom'

export function PrintPortal({ id, width, landscape = false, children }: {
  id: string
  width: number
  landscape?: boolean
  children: React.ReactNode
}) {
  return createPortal(
    <div className="print-portal">
      <style>{`@media print { @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: ${landscape ? 0 : '10mm'}; } }`}</style>
      <div id={id} style={{ width, background: '#fff', color: '#111' }}>{children}</div>
    </div>,
    document.body,
  )
}

/** Waits for the portal to render, then opens the print dialog. */
export function printAfterRender() {
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()))
}

export const afterRender = () =>
  new Promise<void>((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())))
