const BASE = '/api'

export type User = {
  id: number
  email: string
  first_name: string
  last_name: string
  is_organizer: boolean
  birth_date: string | null
  location: string
}

export type Festival = {
  id: number
  series_id: number
  name: string
  description: string
  start_date: string
  end_date: string
  location: string
  status: string
  organizer_id: number
  created_at: string
}

export type SeriesEdition = {
  id: number
  name: string
  description: string
  start_date: string
  end_date: string
  location: string
  status: string
}

export type Series = {
  id: number
  name: string
  editions: SeriesEdition[]
}

export type TeamMember = {
  user_id: number
  first_name: string
  last_name: string
  location: string | null
  role: 'ORGANIZER' | 'CO_ADMIN'
  joined_at: string
}

export type FestivalTeam = {
  id: number
  name: string
  order: number
  capacity: number
}

export type ApplicationTeamChoice = {
  team_id: number
  team_name: string
  order: number
}

export type Ban = {
  id: number
  user_id: number
  first_name: string
  last_name: string
  reason: string
  created_at: string
}

export type ApplicationAdmin = {
  id: number
  applied_at: string
  status: string
  is_banned: boolean
  applicant_id: number
  applicant: { first_name: string; last_name: string; age: number | null; location: string | null }
  team_choices: ApplicationTeamChoice[]
  teammate_preference: string
  prior_accepted_count: number
}

function getToken() {
  return localStorage.getItem('token')
}

export function setToken(token: string) {
  localStorage.setItem('token', token)
}

export function clearToken() {
  localStorage.removeItem('token')
  localStorage.removeItem('user')
}

export function isAuthenticated() {
  return !!getToken()
}

export function getUser(): User | null {
  const raw = localStorage.getItem('user')
  return raw ? JSON.parse(raw) : null
}

export function setUser(user: User) {
  localStorage.setItem('user', JSON.stringify(user))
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
    if (res.status === 401) clearToken()
    const body = await res.json().catch(() => ({}))
    throw { status: res.status, detail: body.detail ?? 'Something went wrong' }
  }

  if (res.status === 204) return undefined as T
  return res.json()
}

export const api = {
  register: (data: { email: string; password: string; first_name: string; last_name: string; birth_date: string; location: string }) =>
    request<User>('/auth/register', { method: 'POST', body: JSON.stringify(data) }),

  login: (data: { email: string; password: string }) =>
    request<{ token: string }>('/auth/login', { method: 'POST', body: JSON.stringify(data) }),

  me: () => request<User>('/auth/me'),

  updateMe: (data: { first_name: string; last_name: string; birth_date: string; location: string }) =>
    request<User>('/auth/me', { method: 'PATCH', body: JSON.stringify(data) }),

  updateEmail: (data: { email: string; current_password: string }) =>
    request<User>('/auth/me/email', { method: 'PUT', body: JSON.stringify(data) }),

  updatePassword: (data: { current_password: string; new_password: string }) =>
    request<void>('/auth/me/password', { method: 'PUT', body: JSON.stringify(data) }),

  logout: () => request<void>('/auth/logout', { method: 'POST' }),

  myFestivals: () => request<Festival[]>('/festivals'),

  listSeries: () => request<Series[]>('/festivals/series'),

  createEdition: (seriesId: number, data: { name: string; description: string; location: string; start_date: string; end_date: string }) =>
    request<Festival>(`/festivals/series/${seriesId}/editions`, { method: 'POST', body: JSON.stringify(data) }),

  coAdminFestivals: () => request<Festival[]>('/festivals/co-admin'),

  joinAsAdmin: (code: string) =>
    request<Festival>('/festivals/join-admin', { method: 'POST', body: JSON.stringify({ code }) }),

  getFestival: (id: number) => request<Festival>(`/festivals/${id}`),

  getAccessCode: (id: number) => request<{ access_code: string }>(`/festivals/${id}/access-code`),

  rotateCode: (id: number) =>
    request<{ access_code: string }>(`/festivals/${id}/rotate-code`, { method: 'POST' }),

  festivalTeam: (id: number) => request<TeamMember[]>(`/festivals/${id}/team`),

  kickCoAdmin: (festivalId: number, userId: number) =>
    request<void>(`/festivals/${festivalId}/team/${userId}`, { method: 'DELETE' }),

  transferOwnership: (festivalId: number, userId: number) =>
    request<Festival>(`/festivals/${festivalId}/transfer-ownership`, { method: 'POST', body: JSON.stringify({ user_id: userId }) }),

  createFestival: (data: { name: string; description: string; location: string; start_date: string; end_date: string }) =>
    request<Festival>('/festivals', { method: 'POST', body: JSON.stringify(data) }),

  updateFestival: (id: number, data: { name: string; description: string; location: string; start_date: string; end_date: string }) =>
    request<Festival>(`/festivals/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  transitionFestival: (id: number, status: string) =>
    request<Festival>(`/festivals/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),

  openFestivals: () =>
    request<{ id: number; name: string; description: string; start_date: string; end_date: string; location: string }[]>(
      '/applications/open-festivals',
    ),

  myApplications: () =>
    request<{ id: number; applied_at: string; status: string; festival: { id: number; name: string; description: string; start_date: string; end_date: string; location: string; status: string } }[]>(
      '/applications/mine',
    ),

  festivalApplications: (festivalId: number) =>
    request<ApplicationAdmin[]>(`/festivals/${festivalId}/applications`),

  reviewApplication: (festivalId: number, appId: number, status: 'ACCEPTED' | 'REJECTED') =>
    request<ApplicationAdmin>(
      `/festivals/${festivalId}/applications/${appId}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
    ),

  festivalBans: (festivalId: number) =>
    request<Ban[]>(`/festivals/${festivalId}/bans`),

  banUser: (festivalId: number, userId: number, reason: string) =>
    request<Ban>(`/festivals/${festivalId}/bans`, { method: 'POST', body: JSON.stringify({ user_id: userId, reason }) }),

  unbanUser: (festivalId: number, userId: number) =>
    request<void>(`/festivals/${festivalId}/bans/${userId}`, { method: 'DELETE' }),

  listTeams: (festivalId: number) =>
    request<FestivalTeam[]>(`/festivals/${festivalId}/teams`),

  createTeam: (festivalId: number, name: string, capacity = 0) =>
    request<FestivalTeam>(`/festivals/${festivalId}/teams`, { method: 'POST', body: JSON.stringify({ name, capacity }) }),

  updateTeam: (festivalId: number, teamId: number, name: string, capacity = 0) =>
    request<FestivalTeam>(`/festivals/${festivalId}/teams/${teamId}`, { method: 'PUT', body: JSON.stringify({ name, capacity }) }),

  deleteTeam: (festivalId: number, teamId: number) =>
    request<void>(`/festivals/${festivalId}/teams/${teamId}`, { method: 'DELETE' }),

  reorderTeams: (festivalId: number, ids: number[]) =>
    request<FestivalTeam[]>(`/festivals/${festivalId}/teams/order`, { method: 'PATCH', body: JSON.stringify({ ids }) }),

  devUsers: () =>
    request<{ id: number; email: string; first_name: string; last_name: string }[]>('/dev/users'),

  devImpersonate: (userId: number) =>
    request<{ token: string }>(`/dev/impersonate/${userId}`, { method: 'POST' }),

  getFestivalForm: (festivalId: number) =>
    request<{ id: number; name: string; teams: FestivalTeam[] }>(
      `/festivals/${festivalId}/form`,
    ),

  apply: (festivalId: number, data: { team_ids: number[]; teammate_preference: string }) =>
    request<{ id: number; festival_id: number; applied_at: string }>(
      `/applications/festivals/${festivalId}/apply`,
      { method: 'POST', body: JSON.stringify(data) },
    ),

  withdrawApplication: (applicationId: number) =>
    request<{ id: number; applied_at: string; status: string; festival: object }>(
      `/applications/${applicationId}/withdraw`,
      { method: 'POST' },
    ),
}
