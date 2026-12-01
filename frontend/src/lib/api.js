// Cliente del backend (FastAPI en /api) con sesión real (JWT).

const BASE = '/api'
const TOKEN_KEY = 'af_token'

export const getToken = () => localStorage.getItem(TOKEN_KEY)
const setToken = (t) => localStorage.setItem(TOKEN_KEY, t)
export const logout = () => localStorage.removeItem(TOKEN_KEY)

const authHeaders = () => {
  const t = getToken()
  return t ? { Authorization: `Bearer ${t}` } : {}
}

async function handle(res, path) {
  if (res.status === 401) {
    logout()
    if (location.pathname !== '/login') location.assign('/login')
    throw new Error('Sesión expirada')
  }
  if (!res.ok) {
    let detail = `${res.status} ${path}`
    try {
      const j = await res.json()
      if (j?.detail) detail = j.detail
    } catch { /* ignore */ }
    throw new Error(detail)
  }
  return res.json()
}

async function get(path) {
  return handle(await fetch(BASE + path, { headers: authHeaders() }), path)
}

async function post(path, body) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  })
  return handle(res, path)
}

async function patch(path, body) {
  const res = await fetch(BASE + path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  })
  return handle(res, path)
}

async function put(path, body) {
  const res = await fetch(BASE + path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  })
  return handle(res, path)
}

async function del(path) {
  const res = await fetch(BASE + path, {
    method: 'DELETE',
    headers: authHeaders(),
  })
  return handle(res, path)
}

export async function login(identifier, password, asRole) {
  const body = { identifier, password }
  if (asRole) body.as_role = asRole
  const res = await fetch(BASE + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.status === 401) throw new Error('invalid_credentials')
  if (!res.ok) throw new Error('login_failed')
  const data = await res.json()
  setToken(data.access_token)
  return data.user
}

export async function switchRole(asRole) {
  const data = await post('/auth/switch-role', { as_role: asRole })
  if (data?.access_token) setToken(data.access_token)
  return data.user
}

export const updateLang = (lang) => patch('/me/lang', { lang })

export const me = () => get('/auth/me')
export const getClassTypes = () => get('/class-types')
export const getAvailability = (date) => get('/availability' + (date ? `?date=${date}` : ''))
export const getAvailabilityMonth = (ym) => get(`/availability/month?ym=${ym}`)
export const getLessons = () => get('/lessons')
export const getCatalogStats = () => get('/catalog/stats')
export const getLesson = (id) => get(`/lessons/${id}`)
export const getVocab = (id) => get(`/lessons/${id}/vocab`)
export const getAula = (id) => get(`/aula/${id}`)
export const getAulaWsTicket = (id) => post(`/aula/${id}/ws-ticket`, {})
export const getBookings = () => get('/bookings')
export const createBooking = (payload) => post('/bookings', payload)
export const getAdminToday = () => get('/admin/today')
export const getAdminStats = () => get('/admin/stats')
export const getStudents = () => get('/admin/students')
export const createStudent = (payload) => post('/admin/students', payload)
export const getPendingBookings = () => get('/admin/bookings/pending')
export const confirmBooking = (id) => post(`/admin/bookings/${id}/confirm`, {})
export const rejectBooking = (id) => post(`/admin/bookings/${id}/reject`, {})
export const getAdminSchedule = () => get('/admin/schedule')
export const updateAdminSchedule = (days) => put('/admin/schedule', { days })
export const getStudentProgress = (sid) => get(`/admin/students/${sid}/progress`)
export const completeLesson = (id) => post(`/lessons/${id}/complete`, {})
export const getMyProgress = () => get('/me/progress')
export const getWeeklyProgress = () => get('/me/progress/weekly')
export const getProgressFull = () => get('/me/progress/full')
export const pingStudy = (minutes = 1) => post('/me/study/ping', { minutes })
export const getStudentSkills = (sid) => get(`/admin/students/${sid}/skills`)
export const setStudentSkills = (sid, payload) => put(`/admin/students/${sid}/skills`, payload)
export const finalizeClass = (payload) => post('/admin/classes/finalize', payload)
export const getHomework = () => get('/me/homework')

// Notas persistentes del Aula + Memoria de estudio + Cuestionarios estilo NotebookLM
export const getSessionNotes = (roomKey) => get(`/memory/session/${encodeURIComponent(roomKey)}`)
export const saveSessionNotes = (roomKey, payload) => put(`/memory/session/${encodeURIComponent(roomKey)}`, payload)
export const getStudyMemory = (studentId) => get('/study/memory' + (studentId ? `?student_id=${studentId}` : ''))
export const createStudySource = (payload) => post('/study/sources', payload)
export const deleteStudySource = (noteId) => del(`/study/sources/${noteId}`)
export const getStudyQuizzes = (studentId) => get('/study/quizzes' + (studentId ? `?student_id=${studentId}` : ''))
export const generateStudyQuiz = (payload) => post('/study/quizzes/generate', payload)
export const submitQuizAttempt = (quizId, answers) => post(`/study/quizzes/${quizId}/attempt`, { answers })
export const getDelfStats = (studentId) => get('/study/delf/stats' + (studentId ? `?student_id=${studentId}` : ''))
export const generateDelfQuiz = (payload) => post('/study/delf/generate', payload)

// Guiones de clase (profesor privado + alumno compartible) e imagen única
export const getScriptBookings = () => get('/scripts/bookings')
export const getScripts = (params = {}) => {
  const qs = new URLSearchParams()
  if (params.student_id) qs.set('student_id', params.student_id)
  if (params.booking_id) qs.set('booking_id', params.booking_id)
  const q = qs.toString()
  return get('/scripts' + (q ? `?${q}` : ''))
}
export const getScript = (id) => get(`/scripts/${id}`)
export const generateScript = (payload) => post('/scripts/generate', payload)
export const updateScript = (id, payload) => patch(`/scripts/${id}`, payload)
export const deleteScript = (id) => del(`/scripts/${id}`)
export const regenerateScriptImage = (id, payload = {}) => post(`/scripts/${id}/regenerate-image`, payload)
export const sendScriptToMemory = (id) => post(`/scripts/${id}/send-to-memory`, {})
