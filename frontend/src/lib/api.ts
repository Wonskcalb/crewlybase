const BASE = '/api'

function getToken() {
  return localStorage.getItem('token')
}

export function setToken(token: string) {
  localStorage.setItem('token', token)
}

export function clearToken() {
  localStorage.removeItem('token')
}

export function isAuthenticated() {
  return !!getToken()
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken()
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })

  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw { status: res.status, detail: body.detail ?? 'Something went wrong' }
  }

  if (res.status === 204) return undefined as T
  return res.json()
}

export const api = {
  register: (data: { email: string; password: string; first_name: string; last_name: string }) =>
    request<{ id: number; email: string; first_name: string; last_name: string; is_organizer: boolean }>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  login: (data: { email: string; password: string }) =>
    request<{ token: string }>('/auth/login', { method: 'POST', body: JSON.stringify(data) }),

  logout: () => request<void>('/auth/logout', { method: 'POST' }),

  openFestivals: () =>
    request<{ id: number; name: string; description: string; start_date: string; end_date: string; location: string }[]>(
      '/applications/open-festivals',
    ),

  apply: (festivalId: number) =>
    request<{ id: number; festival_id: number; applied_at: string }>(
      `/applications/festivals/${festivalId}/apply`,
      { method: 'POST' },
    ),
}
