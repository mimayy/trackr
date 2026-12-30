import { useEffect, useState } from 'react'
import { ApiError, api } from '../lib/api'
import { Alert, Modal, Spinner } from './ui'

/**
 * Opens an activity's photo evidence for a supervisor or administrator.
 *
 * Photos are private: they are fetched with the signed-in user's token through
 * the API, which checks the employee is in the viewer's scope, and shown from a
 * local object URL. A plain <img src> could not carry the token.
 */
export function PhotoButton({ photoId, title }: { photoId: string; title: string }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
        📷 View photo
      </button>
      {open && <PhotoModal photoId={photoId} title={title} onClose={() => setOpen(false)} />}
    </>
  )
}

function PhotoModal({ photoId, title, onClose }: { photoId: string; title: string; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null

    api
      .blobUrl(`/api/supervisor/photos/${photoId}`)
      .then((created) => {
        objectUrl = created
        if (cancelled) {
          URL.revokeObjectURL(created)
        } else {
          setUrl(created)
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof ApiError ? caught.message : 'The photo could not be loaded.')
        }
      })

    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [photoId])

  return (
    <Modal title={title} onClose={onClose} width={720}>
      {error && <Alert tone="error">{error}</Alert>}
      {!error && !url && <Spinner label="Loading photo…" />}
      {url && (
        <img
          src={url}
          alt={title}
          style={{ display: 'block', width: '100%', borderRadius: 'var(--radius-md, 8px)' }}
        />
      )}
    </Modal>
  )
}
