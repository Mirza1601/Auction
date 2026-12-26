import React, { useState } from 'react'
import { iso, parseDate, label } from './date'
export function warning(v) {
  const now = new Date(),
    today = iso(now)
  now.setFullYear(now.getFullYear() - 2)
  return v > today ? 'Future date. ' : v < iso(now) ? 'More than two years ago. ' : ''
}
export function DateField({ value, set }) {
  const [raw, edit] = useState(null)
  React.useEffect(() => {
    if (value) edit(null)
  }, [value])
  return (
    <span>
      <input
        aria-label="Calendar date"
        type="date"
        value={value}
        onChange={(e) => {
          edit(null)
          set(e.target.value)
        }}
      />
      <input
        aria-label="Typed date"
        size="11"
        placeholder="dd/mm/yyyy"
        value={raw ?? value.split('-').reverse().join('/')}
        onChange={(e) => {
          edit(e.target.value)
          set(parseDate(e.target.value))
        }}
        onBlur={() => {
          if (value) edit(null)
        }}
      />
      {value && (
        <small>
          {warning(value)}
          {label(value)}
        </small>
      )}
    </span>
  )
}
