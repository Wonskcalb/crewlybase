import { beforeEach, describe, expect, it, vi } from 'vitest'

// Runs in the node environment — no localStorage, and getToken() reads it.
const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => store.delete(k),
})

const { api, onMutation } = await import('./api')

function respond(status = 200, body: unknown = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    })),
  )
}

describe('onMutation', () => {
  beforeEach(() => {
    store.clear()
    respond()
  })

  it('does not fire for a read', async () => {
    const seen = vi.fn()
    onMutation(seen)

    await api.listTeams(1)

    expect(seen).not.toHaveBeenCalled()
  })

  it('fires once for a write', async () => {
    const seen = vi.fn()
    onMutation(seen)

    await api.createTeam(1, 'Bar', 2)

    expect(seen).toHaveBeenCalledTimes(1)
  })

  it('fires for a 204, which returns no body', async () => {
    respond(204)
    const seen = vi.fn()
    onMutation(seen)

    await api.deleteTeam(1, 2)

    expect(seen).toHaveBeenCalledTimes(1)
  })

  it('stays quiet when the write is rejected', async () => {
    respond(422, { detail: 'nope' })
    const seen = vi.fn()
    onMutation(seen)

    await expect(api.createTeam(1, 'Bar', 2)).rejects.toBeTruthy()

    expect(seen).not.toHaveBeenCalled()
  })

  it('stops calling back after unsubscribing', async () => {
    const seen = vi.fn()
    onMutation(seen)()

    await api.createTeam(1, 'Bar', 2)

    expect(seen).not.toHaveBeenCalled()
  })
})
