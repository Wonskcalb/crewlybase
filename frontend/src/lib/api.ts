import i18n from '../i18n'

declare global {
  interface Window {
    __ENV__?: { API_URL?: string }
  }
}

// Read at runtime (window.__ENV__, injected by docker-entrypoint.d/20-runtime-config.sh
// from the container's API_URL env var), not at build time — keeps the image
// environment-agnostic. Falls back to '/api' for local dev (vite proxy / same-origin).
const BASE = (typeof window !== 'undefined' ? window.__ENV__?.API_URL : undefined) ?? '/api'

export type User = {
  id: number
  email: string
  first_name: string
  last_name: string
  is_organizer: boolean
  birth_date: string | null
  location: string
  language: string
  theme: string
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
  ops_start_date: string | null
  ops_end_date: string | null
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

export type UndoState = {
  can_undo: boolean
  undo_label: string | null
  can_redo: boolean
  redo_label: string | null
}

export type UndoResult = UndoState & { label: string }

export type Series = {
  id: number
  name: string
  editions: SeriesEdition[]
}

export type SeriesRule = {
  key: string
  label: string
  help: string
  /** Numeric inputs the rule expects, keyed by name — drives the form. */
  inputs: Record<string, { label: string; min: number }>
  enabled: boolean
  value: Record<string, number>
}

export type TeamMember = {
  user_id: number
  first_name: string
  last_name: string
  location: string | null
  role: 'ORGANIZER' | 'CO_ADMIN'
  joined_at: string
}

export type OpenSwap = {
  assignment_id: number
  shift_id: number
  held_by: string
  team_name: string | null
  title: string
  start: string
  end: string
  location: string
}

export type FestivalTeam = {
  id: number
  name: string
  order: number
  capacity: number
  /** Keeps the team off the volunteer-to-volunteer swap board. */
  swap_locked: boolean
}

export type TeamRequirement = {
  id: number
  question_id: number
  question_text: string
  accepted: string[]
}

export type AutoAssignPreview = {
  team_ids?: number[]
  date_from?: string
  date_to?: string
}

export type AutoAssignApply = AutoAssignPreview & {
  input_fingerprint: string
}

export type AssignmentRecord = {
  shift_id: number
  application_id: number
  volunteer: string
  score: number
  reasons: string[]
}

export type UnfilledSeat = {
  shift_id: number
  seats_missing: number
  blocked: Record<string, number>
  closest: { application_id: number; volunteer: string; blocking: string }[]
}

export type AutoAssignPlan = {
  mode: string
  input_fingerprint: string
  filled: number
  seats: number
  unfilled: number
  assignments: AssignmentRecord[]
  unfilled_seats: UnfilledSeat[]
  fairness: { mean_hours: number; min_hours: number; max_hours: number; p90_hours: number; over_tolerance: object[] }
  repairs: { moved: string; from_shift_id: number; to_shift_id: number; so_that: string }[]
  warnings: string[]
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

export type FormQuestion = {
  id: number
  text: string
  type: 'short_text' | 'long_text' | 'yes_no' | 'select' | 'multi_select'
  choices: string[]
  required: boolean
  order: number
}

export type FestivalForm = {
  id: number
  name: string
  teams: FestivalTeam[]
  questions: FormQuestion[]
  previous_edition_name: string | null
}

export type MyShift = {
  id: number
  /** The row the volunteer acts on when offering the shift up. */
  assignment_id: number
  open_for_swap: boolean
  /** False when the team is locked, the freeze date passed, or it is closed. */
  swappable: boolean
  festival_id: number
  festival_name: string
  team_name: string | null
  title: string
  start: string
  end: string
  location: string
  notes: string
}

export type Assignment = {
  /** The assignment row itself, not the applicant — that is what moves. */
  id: number
  application_id: number
  first_name: string
  last_name: string
}

export type Assignable = {
  application_id: number
  first_name: string
  last_name: string
  team_ids: number[]
}

export type Shift = {
  id: number
  team_id: number | null
  team_name: string | null
  title: string
  start: string
  end: string
  capacity: number
  location: string
  notes: string
  assignments: Assignment[]
}

export type ShiftPayload = {
  team_id: number | null
  title: string
  start: string
  end: string
  capacity: number
  location: string
  notes: string
  extra_days?: string[]
  slot_minutes?: number | null
}

export type FormAnswer = {
  question_id: number
  question_text: string
  question_type: string
  answer: string
}

export type SeriesVolunteer = {
  user_id: number
  first_name: string
  last_name: string
  email: string
  location: string | null
  is_banned: boolean
  /** Earlier editions of the series that accepted them. */
  accepted_count: number
  accepted_editions: string[]
  applied_count: number
  /** Null when they never applied to the edition currently open. */
  current_status: string | null
}

export type VolunteerShift = {
  /** The assignment row — that is what a move or a swap acts on. */
  assignment_id: number
  shift_id: number
  team_name: string | null
  title: string
  start: string
  end: string
  location: string
}

export type SeriesVolunteerDetail = SeriesVolunteer & {
  ban_reason: string | null
  banned_at: string | null
  /** Null when they did not apply to the edition currently open. */
  current_application: {
    id: number
    applied_at: string
    status: string
    team_choices: ApplicationTeamChoice[]
    teammate_preference: string
    answers: FormAnswer[]
  } | null
  /** Shifts on the edition currently open only. */
  shifts: VolunteerShift[]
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
  answers: FormAnswer[]
}

export type ApplicationDetail = {
  id: number
  applied_at: string
  status: string
  is_banned: boolean
  applicant_id: number
  applicant: { first_name: string; last_name: string; age: number | null; location: string | null }
  team_choices: ApplicationTeamChoice[]
  teammate_preference: string
  prior_accepted_count: number
  prior_accepted_festivals: string[]
  answers: FormAnswer[]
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

const mutationListeners = new Set<() => void>()

/**
 * Run `fn` after every successful non-GET request, from anywhere in the app.
 * Returns the unsubscribe function, so it drops straight into a useEffect.
 *
 * Exists so the undo/redo buttons stay honest without every section having to
 * remember to announce its own mutations — the one thing that would silently
 * rot the moment someone adds an endpoint.
 */
export function onMutation(fn: () => void) {
  mutationListeners.add(fn)
  return () => {
    mutationListeners.delete(fn)
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken()
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Accept-Language': i18n.language,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })

  if (!res.ok) {
    // A 401 anywhere but the login form means the session died under us. Dropping
    // the token is not enough — nothing re-renders, so the page stays up and every
    // later action reports "Unauthorized" as if it were its own failure.
    if (res.status === 401 && !path.startsWith('/auth/')) {
      clearToken()
      window.location.href = '/login'
    }
    const body = await res.json().catch(() => ({}))
    throw { status: res.status, detail: body.detail ?? i18n.t('common.somethingWentWrong') }
  }

  // Every mutation in the app funnels through here, so this is the one place
  // that can notice one without each caller remembering to say so.
  if ((options.method ?? 'GET').toUpperCase() !== 'GET') {
    mutationListeners.forEach(fn => fn())
  }

  if (res.status === 204) return undefined as T
  return res.json()
}

export const api = {
  register: (data: { email: string; password: string; first_name: string; last_name: string; birth_date: string; location: string; altcha: string }) =>
    request<User>('/auth/register', { method: 'POST', body: JSON.stringify(data) }),

  login: (data: { email: string; password: string }) =>
    request<{ token: string }>('/auth/login', { method: 'POST', body: JSON.stringify(data) }),

  me: () => request<User>('/auth/me'),

  updateMe: (data: { first_name?: string; last_name?: string; birth_date?: string; location?: string; language?: string; theme?: string }) =>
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

  listSeriesRules: (seriesId: number) =>
    request<SeriesRule[]>(`/festivals/series/${seriesId}/rules`),

  setSeriesRule: (seriesId: number, key: string, data: { enabled: boolean; value: Record<string, number> }) =>
    request<SeriesRule>(`/festivals/series/${seriesId}/rules/${key}`, { method: 'PUT', body: JSON.stringify(data) }),

  undoState: (festivalId: number) =>
    request<UndoState>(`/festivals/${festivalId}/history`),

  undo: (festivalId: number) =>
    request<UndoResult>(`/festivals/${festivalId}/undo`, { method: 'POST' }),

  redo: (festivalId: number) =>
    request<UndoResult>(`/festivals/${festivalId}/redo`, { method: 'POST' }),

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
    request<{
      id: number; applied_at: string; status: string
      festival: { id: number; name: string; description: string; start_date: string; end_date: string; location: string; status: string }
      team_choices: ApplicationTeamChoice[]
      teammate_preference: string
      answers: FormAnswer[]
    }[]>('/applications/mine'),

  getApplicationDetail: (festivalId: number, appId: number) =>
    request<ApplicationDetail>(`/festivals/${festivalId}/applications/${appId}/detail`),

  seriesVolunteers: (festivalId: number) =>
    request<SeriesVolunteer[]>(`/festivals/${festivalId}/volunteers`),

  seriesVolunteerDetail: (festivalId: number, userId: number) =>
    request<SeriesVolunteerDetail>(`/festivals/${festivalId}/volunteers/${userId}`),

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

  updateTeam: (festivalId: number, teamId: number, name: string, capacity = 0, swapLocked = false) =>
    request<FestivalTeam>(`/festivals/${festivalId}/teams/${teamId}`, { method: 'PUT', body: JSON.stringify({ name, capacity, swap_locked: swapLocked }) }),

  deleteTeam: (festivalId: number, teamId: number) =>
    request<void>(`/festivals/${festivalId}/teams/${teamId}`, { method: 'DELETE' }),

  reorderTeams: (festivalId: number, ids: number[]) =>
    request<FestivalTeam[]>(`/festivals/${festivalId}/teams/order`, { method: 'PATCH', body: JSON.stringify({ ids }) }),

  listShifts: (festivalId: number, teamId?: number) =>
    request<Shift[]>(`/festivals/${festivalId}/shifts${teamId ? `?team_id=${teamId}` : ''}`),

  createShift: (festivalId: number, data: ShiftPayload) =>
    request<Shift[]>(`/festivals/${festivalId}/shifts`, { method: 'POST', body: JSON.stringify(data) }),

  updateShift: (shiftId: number, data: ShiftPayload) =>
    request<Shift>(`/festivals/shifts/${shiftId}`, { method: 'PUT', body: JSON.stringify(data) }),

  deleteShift: (shiftId: number) =>
    request<void>(`/festivals/shifts/${shiftId}`, { method: 'DELETE' }),

  myShifts: () => request<MyShift[]>('/my-schedule/shifts'),

  offerShift: (assignmentId: number, openForSwap: boolean) =>
    request<MyShift>(`/my-schedule/assignments/${assignmentId}/offer`, { method: 'POST', body: JSON.stringify({ open_for_swap: openForSwap }) }),

  openSwaps: (festivalId: number) =>
    request<OpenSwap[]>(`/my-schedule/festivals/${festivalId}/open-swaps`),

  takeShift: (assignmentId: number) =>
    request<MyShift>(`/my-schedule/assignments/${assignmentId}/take`, { method: 'POST' }),

  myShiftsIcs: async () => {
    // Auth lives in a header, so the file has to be fetched and re-exposed as a blob.
    const res = await fetch(`${BASE}/my-schedule/shifts.ics`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
    })
    if (!res.ok) throw { status: res.status, detail: i18n.t('mySchedule.errExport') }
    return URL.createObjectURL(await res.blob())
  },

  listAssignable: (festivalId: number) =>
    request<Assignable[]>(`/festivals/${festivalId}/assignable`),

  assignToShift: (shiftId: number, applicationId: number) =>
    request<Shift>(`/festivals/shifts/${shiftId}/assignments`, { method: 'POST', body: JSON.stringify({ application_id: applicationId }) }),

  moveAssignment: (assignmentId: number, data: { target_shift_id: number; swap_with_application_id?: number }) =>
    request<Shift[]>(`/festivals/assignments/${assignmentId}/move`, { method: 'POST', body: JSON.stringify(data) }),

  unassignFromShift: (shiftId: number, applicationId: number) =>
    request<Shift>(`/festivals/shifts/${shiftId}/assignments/${applicationId}`, { method: 'DELETE' }),

  setOpsWindow: (festivalId: number, ops_start_date: string | null, ops_end_date: string | null) =>
    request<{ ops_start_date: string | null; ops_end_date: string | null; window_start: string; window_end: string }>(
      `/festivals/${festivalId}/ops-window`,
      { method: 'PUT', body: JSON.stringify({ ops_start_date, ops_end_date }) },
    ),

  devUsers: () =>
    request<{ id: number; email: string; first_name: string; last_name: string }[]>('/dev/users'),

  devImpersonate: (userId: number) =>
    request<{ token: string }>(`/dev/impersonate/${userId}`, { method: 'POST' }),

  getFestivalForm: (festivalId: number) =>
    request<FestivalForm>(`/festivals/${festivalId}/form`),

  getFormManage: (festivalId: number) =>
    request<FestivalForm>(`/festivals/${festivalId}/form/manage`),

  createQuestion: (festivalId: number, data: { text: string; type: string; choices: string[]; required: boolean }) =>
    request<FormQuestion>(`/festivals/${festivalId}/form/questions`, { method: 'POST', body: JSON.stringify(data) }),

  updateQuestion: (festivalId: number, questionId: number, data: { text: string; type: string; choices: string[]; required: boolean }) =>
    request<FormQuestion>(`/festivals/${festivalId}/form/questions/${questionId}`, { method: 'PATCH', body: JSON.stringify(data) }),

  deleteQuestion: (festivalId: number, questionId: number) =>
    request<void>(`/festivals/${festivalId}/form/questions/${questionId}`, { method: 'DELETE' }),

  reorderQuestions: (festivalId: number, ids: number[]) =>
    request<FormQuestion[]>(`/festivals/${festivalId}/form/questions/reorder`, { method: 'POST', body: JSON.stringify({ ids }) }),

  copyQuestionsFromPrevious: (festivalId: number, overwrite = false) =>
    request<FormQuestion[]>(`/festivals/${festivalId}/form/copy-from-previous?overwrite=${overwrite}`, { method: 'POST' }),

  updateAnswers: (applicationId: number, answers: Record<number, string>) =>
    request<FormAnswer[]>(`/applications/${applicationId}/answers`, { method: 'PUT', body: JSON.stringify({ answers }) }),

  apply: (festivalId: number, data: { team_ids: number[]; teammate_preference: string; answers: Record<number, string> }) =>
    request<{ id: number; festival_id: number; applied_at: string }>(
      `/applications/festivals/${festivalId}/apply`,
      { method: 'POST', body: JSON.stringify(data) },
    ),

  withdrawApplication: (applicationId: number) =>
    request<{ id: number; applied_at: string; status: string; festival: object }>(
      `/applications/${applicationId}/withdraw`,
      { method: 'POST' },
    ),

  listRequirements: (festivalId: number, teamId: number) =>
    request<TeamRequirement[]>(`/festivals/${festivalId}/teams/${teamId}/requirements`),

  createRequirement: (festivalId: number, teamId: number, data: { question_id: number; accepted: string[] }) =>
    request<TeamRequirement>(`/festivals/${festivalId}/teams/${teamId}/requirements`, { method: 'POST', body: JSON.stringify(data) }),

  deleteRequirement: (festivalId: number, teamId: number, requirementId: number) =>
    request<void>(`/festivals/${festivalId}/teams/${teamId}/requirements/${requirementId}`, { method: 'DELETE' }),

  autoAssignPreview: (festivalId: number, data?: AutoAssignPreview) =>
    request<AutoAssignPlan>(`/festivals/${festivalId}/schedule/auto-assign/preview`, { method: 'POST', body: JSON.stringify(data ?? {}) }),

  autoAssignApply: (festivalId: number, data: AutoAssignApply) =>
    request<AutoAssignPlan>(`/festivals/${festivalId}/schedule/auto-assign/apply`, { method: 'POST', body: JSON.stringify(data) }),

  clearAssignments: (festivalId: number, params?: { team_ids?: number[]; date_from?: string; date_to?: string }) => {
    const qs = new URLSearchParams()
    if (params?.team_ids) params.team_ids.forEach(id => qs.append('team_ids', String(id)))
    if (params?.date_from) qs.set('date_from', params.date_from)
    if (params?.date_to) qs.set('date_to', params.date_to)
    const query = qs.toString() ? `?${qs}` : ''
    return request<{ deleted: number }>(`/festivals/${festivalId}/schedule/assignments${query}`, { method: 'DELETE' })
  },
}
