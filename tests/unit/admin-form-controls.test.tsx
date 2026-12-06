import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AdminField,
  AdminInput,
  AdminSelect,
  AdminTextarea,
} from '../../src/components/admin/AdminFormControls'
import { NativeSelectOption } from '../../src/components/ui/native-select'

afterEach(() => {
  cleanup()
})

function ReasonForm() {
  const [reason, setReason] = useState('')
  const trimmed = reason.trim()
  return (
    <AdminField
      label="Alasan penyesuaian"
      htmlFor="reason-field"
      error={trimmed.length > 200 ? 'Maksimal 200 karakter.' : null}
    >
      <AdminTextarea
        id="reason-field"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </AdminField>
  )
}

describe('admin form controls', () => {
  it('associates a field label with its control', () => {
    render(
      <AdminField label="Nama tampilan" htmlFor="display-name">
        <AdminInput id="display-name" />
      </AdminField>,
    )

    expect(screen.getByLabelText('Nama tampilan').tagName).toBe('INPUT')
  })

  it('shows the validation message next to the field it describes', () => {
    render(<ReasonForm />)

    fireEvent.change(screen.getByLabelText('Alasan penyesuaian'), {
      target: { value: 'x'.repeat(201) },
    })

    expect(screen.getByText('Maksimal 200 karakter.')).toBeTruthy()
  })

  it('reports the chosen option through the change handler', () => {
    const received: string[] = []
    render(
      <AdminSelect
        aria-label="Filter status"
        value="all"
        onChange={(event) => received.push(event.target.value)}
      >
        <NativeSelectOption value="all">Semua status</NativeSelectOption>
        <NativeSelectOption value="active">Aktif</NativeSelectOption>
      </AdminSelect>,
    )

    fireEvent.change(screen.getByRole('combobox', { name: 'Filter status' }), {
      target: { value: 'active' },
    })

    expect(received).toEqual(['active'])
  })
})
