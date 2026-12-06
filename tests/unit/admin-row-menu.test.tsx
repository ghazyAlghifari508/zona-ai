import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AdminRowMenu,
  AdminRowMenuItem,
  AdminRowMenuSeparator,
} from '../../src/components/admin/AdminRowMenu'

afterEach(() => {
  cleanup()
})

function openMenu(triggerName: string) {
  const trigger = screen.getByRole('button', { name: triggerName })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  fireEvent.click(trigger)
}

describe('AdminRowMenu', () => {
  it('runs the selected action from the row ellipsis menu', () => {
    const onDelete = vi.fn()
    render(
      <AdminRowMenu label="Aksi untuk Pengguna Uji">
        <AdminRowMenuItem>Blokir akun</AdminRowMenuItem>
        <AdminRowMenuSeparator />
        <AdminRowMenuItem destructive onSelect={onDelete}>
          Hapus pengguna
        </AdminRowMenuItem>
      </AdminRowMenu>,
    )

    openMenu('Aksi untuk Pengguna Uji')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hapus pengguna' }))

    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('does not open while the row trigger is disabled', () => {
    render(
      <AdminRowMenu label="Aksi terkunci" disabled>
        <AdminRowMenuItem>Blokir akun</AdminRowMenuItem>
      </AdminRowMenu>,
    )

    openMenu('Aksi terkunci')

    expect(screen.queryByRole('menuitem', { name: 'Blokir akun' })).toBeNull()
  })
})
