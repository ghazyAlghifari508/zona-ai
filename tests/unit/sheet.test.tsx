import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '../../src/components/ui/sheet'

function ControlledSheet() {
  const [open, setOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger>Buka uji</SheetTrigger>
      <SheetContent>
        <SheetTitle>Judul uji</SheetTitle>
        <SheetDescription>Deskripsi uji</SheetDescription>
        <p>Isi uji</p>
      </SheetContent>
    </Sheet>
  )
}

describe('Sheet', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders its content as a dialog named by the title', async () => {
    render(<ControlledSheet />)

    fireEvent.click(screen.getByRole('button', { name: 'Buka uji' }))

    expect(
      await screen.findByRole('dialog', { name: 'Judul uji' }),
    ).toBeTruthy()
  })

  it('closes on Escape and returns focus to the trigger', async () => {
    render(<ControlledSheet />)
    const trigger = screen.getByRole('button', { name: 'Buka uji' })
    fireEvent.click(trigger)
    await screen.findByRole('dialog', { name: 'Judul uji' })

    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    })

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })
})
