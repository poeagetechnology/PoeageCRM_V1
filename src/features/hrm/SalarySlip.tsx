import { formatCurrency } from '@/lib/utils'

export interface SlipData {
  employeeName: string
  employeeId: string
  designation: string
  department: string
  /** YYYY-MM */
  period: string
  attendance?: [string, number][]
  earnings: [string, number][]
  deductions: [string, number][]
  netPay: number
}

export const periodName = (period: string) => {
  const [year, month] = period.split('-').map(Number)
  return year && month ? new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }) : period
}

export const slipFileName = (data: SlipData) =>
  `salary-slip-${data.employeeName.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'employee'}-${data.period}.pdf`

/** Inline styles only: this is printed and captured to PDF outside the app theme. */
export function SalarySlip({ data, company }: { data: SlipData; company: string }) {
  const rows = (items: [string, number][], color: string, sign: string) => items.map(([label, value]) => (
    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: 13, borderBottom: '1px solid #f3f4f6' }}>
      <span style={{ color: '#4b5563' }}>{label}</span>
      <span style={{ fontWeight: 600, color }}>{sign}{formatCurrency(value)}</span>
    </div>
  ))

  return (
    <div style={{ padding: '40px 48px', fontFamily: 'Arial, sans-serif', color: '#111' }}>
      <div style={{ background: '#1e3a8a', borderRadius: 10, padding: '20px 28px', color: '#fff', marginBottom: 28, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontSize: 20, fontWeight: 700 }}>{company}</div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>SALARY SLIP</div>
          <div style={{ fontSize: 12 }}>{periodName(data.period)}</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 24, padding: '16px 0', borderBottom: '1px solid #e5e7eb' }}>
        {[
          ['Employee Name', data.employeeName], ['Employee ID', data.employeeId.slice(0, 8).toUpperCase()],
          ['Designation', data.designation || '—'], ['Department', data.department || '—'],
          ['Pay Period', periodName(data.period)], ['Payment Mode', 'Bank Transfer'],
        ].map(([label, value]) => (
          <div key={label}>
            <div style={{ fontSize: 10, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 1 }}>{label}</div>
            <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}>{value}</div>
          </div>
        ))}
      </div>

      {data.attendance && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${data.attendance.length}, 1fr)`, gap: 12, marginBottom: 24 }}>
          {data.attendance.map(([label, value]) => (
            <div key={label} style={{ background: '#f9fafb', borderRadius: 8, padding: '12px 8px', textAlign: 'center' }}>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#1e3a8a' }}>{value}</div>
              <div style={{ fontSize: 10, color: '#6b7280', marginTop: 2 }}>{label}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 24 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#1e3a8a', textTransform: 'uppercase', marginBottom: 10 }}>Earnings</div>
          {rows(data.earnings, '#111', '')}
        </div>
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#dc2626', textTransform: 'uppercase', marginBottom: 10 }}>Deductions</div>
          {rows(data.deductions, '#dc2626', '−')}
        </div>
      </div>

      <div style={{ background: '#1e3a8a', borderRadius: 10, padding: '16px 24px', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 40 }}>
        <div style={{ fontSize: 14 }}>Net Pay</div>
        <div style={{ fontSize: 26, fontWeight: 700 }}>{formatCurrency(data.netPay)}</div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <div style={{ width: 160, textAlign: 'center', borderTop: '1.5px solid #374151', paddingTop: 6 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>Vignesh K</div>
          <div style={{ fontSize: 10, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 1 }}>Director</div>
        </div>
      </div>
    </div>
  )
}
