import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type AdminFeedbackItem,
  AdminFeedbackView,
} from '../../src/routes/admin/feedback'

const listFeedback = vi.fn()
const updateFeedbackStatus = vi.fn()

vi.mock('../../src/server/functions/feedback', () => ({
  listFeedbackFn: (...args: unknown[]) => listFeedback(...args),
  updateFeedbackStatusFn: (...args: unknown[]) => updateFeedbackStatus(...args),
}))

const newBugReport: AdminFeedbackItem = {
  id: 'fb-1',
  userId: 'user-1',
  type: 'bug',
  title: 'Respons macet di chat',
  description: 'Balasan berhenti di tengah kalimat.',
  status: 'new',
  attachmentR2Key: null,
  createdAt: '2026-12-05T08:30:00Z',
  updatedAt: null,
  userName: 'Sari Dewi',
  userEmail: 'sari@zona.test',
  userImage: null,
}

const resolvedIdea: AdminFeedbackItem = {
  id: 'fb-2',
  userId: 'user-2',
  type: 'feature',
  title: 'Ekspor percakapan',
  description: 'Tambahkan tombol unduh.',
  status: 'resolved',
  attachmentR2Key: null,
  createdAt: '2026-12-04T10:00:00Z',
  updatedAt: null,
  userName: 'Budi Santoso',
  userEmail: 'budi@zona.test',
  userImage: null,
}

function renderFeedback() {
  return render(
    <AdminFeedbackView
      initialData={{
        feedback: [newBugReport, resolvedIdea],
        total: 2,
        page: 1,
        limit: 20,
      }}
    />,
  )
}

beforeEach(() => {
  listFeedback.mockReset()
  updateFeedbackStatus.mockReset()
  updateFeedbackStatus.mockResolvedValue({ success: true })
})

afterEach(() => {
  cleanup()
})

describe('AdminFeedbackView', () => {
  it('requests the filtered list when the status filter changes', async () => {
    listFeedback.mockResolvedValue({
      feedback: [resolvedIdea],
      total: 1,
      page: 1,
      limit: 20,
    })
    renderFeedback()

    fireEvent.change(screen.getByTestId('admin-feedback-status-filter'), {
      target: { value: 'resolved' },
    })

    await waitFor(() =>
      expect(listFeedback).toHaveBeenLastCalledWith({
        data: { page: 1, limit: 20, status: 'resolved', type: 'all' },
      }),
    )
  })

  it('saves the reviewed status and reflects it in the list row', async () => {
    renderFeedback()

    fireEvent.click(screen.getByTestId(`view-feedback-btn-${newBugReport.id}`))
    fireEvent.change(screen.getByLabelText('Status feedback'), {
      target: { value: 'resolved' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }))

    await waitFor(() =>
      expect(updateFeedbackStatus).toHaveBeenCalledWith({
        data: {
          feedbackId: newBugReport.id,
          status: 'resolved',
          adminNotes: null,
        },
      }),
    )
    await waitFor(() => {
      const row = screen.getByTestId(`admin-feedback-row-${newBugReport.id}`)
      expect(within(row).getByText('Selesai')).toBeTruthy()
    })
  })

  it('keeps the review open and shows the failure when saving is rejected', async () => {
    updateFeedbackStatus.mockRejectedValueOnce(
      new Error('Status tidak tersimpan.'),
    )
    renderFeedback()

    fireEvent.click(screen.getByTestId(`view-feedback-btn-${newBugReport.id}`))
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }))

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'Status tidak tersimpan.',
      ),
    )
    expect(screen.getByTestId('feedback-detail-modal')).toBeTruthy()
  })

  it('separates a failed list request from an empty filter result', async () => {
    listFeedback.mockRejectedValueOnce(new Error('network down'))
    listFeedback.mockResolvedValueOnce({
      feedback: [newBugReport],
      total: 1,
      page: 1,
      limit: 20,
    })
    renderFeedback()

    fireEvent.change(screen.getByTestId('admin-feedback-type-filter'), {
      target: { value: 'bug' },
    })

    await waitFor(() =>
      expect(screen.getByText('Gagal memuat daftar feedback.')).toBeTruthy(),
    )
    expect(screen.queryByText('Tidak ada feedback yang cocok')).toBeNull()

    fireEvent.click(screen.getByTestId('admin-feedback-retry'))

    await waitFor(() =>
      expect(screen.getByText(newBugReport.title)).toBeTruthy(),
    )
    expect(listFeedback).toHaveBeenLastCalledWith({
      data: { page: 1, limit: 20, status: 'all', type: 'bug' },
    })
  })
})
