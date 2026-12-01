import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  FileText, Sparkles, RefreshCw, Brain, Video, Trash2, Lock, Eye, EyeOff,
  Check, Edit3, Save, X, Image as ImageIcon, Plus,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth/AuthContext'
import {
  getScripts, getScriptBookings, getStudents, generateScript, updateScript,
  deleteScript, regenerateScriptImage, sendScriptToMemory,
} from '../lib/api'
import { TeacherScriptView, StudentScriptView } from '../components/ClassScriptContent'

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1']
const DURATIONS = [30, 50, 60]

export default function GuionesClase() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const isTeacher = ['admin', 'teacher'].includes(user?.role)
  const [searchParams, setSearchParams] = useSearchParams()

  const requestedId = Number(searchParams.get('id') || 0) || null
  const requestedStudent = Number(searchParams.get('student') || 0) || ''
  const requestedBooking = Number(searchParams.get('booking') || 0) || ''

  const [scripts, setScripts] = useState([])
  const [selected, setSelected] = useState(null)
  const [students, setStudents] = useState([])
  const [bookings, setBookings] = useState([])
  const [loading, setLoading] = useState(true)

  // Generación (solo profesor)
  const [topic, setTopic] = useState('')
  const [studentId, setStudentId] = useState(requestedStudent ? String(requestedStudent) : '')
  const [bookingId, setBookingId] = useState(requestedBooking ? String(requestedBooking) : '')
  const [level, setLevel] = useState('A1')
  const [duration, setDuration] = useState(50)
  const [extraNotes, setExtraNotes] = useState('')
  const [shareNew, setShareNew] = useState(true)
  const [aiImgNew, setAiImgNew] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [genError, setGenError] = useState('')
  const [formOpen, setFormOpen] = useState(true)

  // Workspace del guion seleccionado
  const [viewTab, setViewTab] = useState('teacher') // teacher | student
  const [promptOpen, setPromptOpen] = useState(false)
  const [promptDraft, setPromptDraft] = useState('')
  const [regenBusy, setRegenBusy] = useState(false)
  const [memDone, setMemDone] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editDraft, setEditDraft] = useState(null)
  const [savingEdit, setSavingEdit] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    const loaders = [getScripts()]
    if (isTeacher) {
      loaders.push(getStudents().catch(() => []))
      loaders.push(getScriptBookings().catch(() => []))
    }
    Promise.all(loaders)
      .then(([scList, stuList, bkList]) => {
        if (cancelled) return
        setScripts(scList || [])
        if (stuList) setStudents(stuList)
        if (bkList) setBookings(bkList)
        if (scList && scList.length > 0) {
          const hit = (requestedId && scList.find((x) => x.id === requestedId)) || scList[0]
          setSelected(hit)
          setPromptDraft(hit.image_prompt || '')
          if (requestedId) setFormOpen(false)
        }
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTeacher])

  // Si se elige una reserva vinculada, pre-rellena alumno y nivel automáticamente
  function onPickBooking(val) {
    setBookingId(val)
    if (!val) return
    const bk = bookings.find((b) => String(b.id) === String(val))
    if (bk) {
      if (bk.student_id) setStudentId(String(bk.student_id))
      if (bk.level && LEVELS.includes(bk.level.toUpperCase())) setLevel(bk.level.toUpperCase())
    }
  }

  function selectScript(sc) {
    setSelected(sc)
    setPromptDraft(sc.image_prompt || '')
    setEditing(false)
    setEditDraft(null)
    setMemDone(false)
    setSearchParams({ id: String(sc.id) }, { replace: true })
  }

  async function onCreate(e) {
    e.preventDefault()
    if (!topic.trim() || generating) return
    setGenError('')
    setGenerating(true)
    try {
      const created = await generateScript({
        topic: topic.trim(),
        level,
        duration_min: duration,
        student_id: studentId ? Number(studentId) : null,
        booking_id: bookingId ? Number(bookingId) : null,
        extra_notes: extraNotes.trim(),
        share_with_student: shareNew,
        generate_ai_image: aiImgNew,
      })
      setScripts((prev) => [created, ...prev])
      selectScript(created)
      setTopic('')
      setExtraNotes('')
      setFormOpen(false)
    } catch (err) {
      setGenError(err?.message || t('estudio.genError'))
    } finally {
      setGenerating(false)
    }
  }

  async function toggleShare() {
    if (!selected || !isTeacher) return
    const next = !selected.share_with_student
    try {
      const upd = await updateScript(selected.id, { share_with_student: next })
      setScripts((prev) => prev.map((x) => (x.id === upd.id ? upd : x)))
      setSelected(upd)
    } catch { /* ignore */ }
  }

  async function onRegenerateImg(useAi = true) {
    if (!selected || regenBusy) return
    setRegenBusy(true)
    try {
      const upd = await regenerateScriptImage(selected.id, {
        prompt: promptDraft.trim() || undefined,
        use_ai: useAi,
      })
      setScripts((prev) => prev.map((x) => (x.id === upd.id ? upd : x)))
      setSelected(upd)
      setPromptDraft(upd.image_prompt || '')
    } catch { /* ignore */ } finally {
      setRegenBusy(false)
    }
  }

  async function onSendMemory() {
    if (!selected || !isTeacher) return
    try {
      await sendScriptToMemory(selected.id)
      setMemDone(true)
      setTimeout(() => setMemDone(false), 3000)
    } catch { /* ignore */ }
  }

  async function onDelete() {
    if (!selected || !isTeacher) return
    try {
      await deleteScript(selected.id)
      const rest = scripts.filter((x) => x.id !== selected.id)
      setScripts(rest)
      setSelected(rest[0] || null)
      if (rest[0]) setPromptDraft(rest[0].image_prompt || '')
    } catch { /* ignore */ }
  }

  function startEdit() {
    if (!selected) return
    setEditDraft({
      title: selected.title || '',
      objectiveTeacher: selected.teacher_script?.objective || '',
      planB: selected.teacher_script?.plan_b || '',
      objectiveStudent: selected.student_script?.objective || '',
      activityStudent: selected.student_script?.mini_activity || '',
    })
    setEditing(true)
  }

  async function saveEdit() {
    if (!selected || !editDraft || savingEdit) return
    setSavingEdit(true)
    try {
      const upd = await updateScript(selected.id, {
        title: editDraft.title,
        teacher_script: {
          ...(selected.teacher_script || {}),
          objective: editDraft.objectiveTeacher,
          plan_b: editDraft.planB,
        },
        student_script: {
          ...(selected.student_script || {}),
          objective: editDraft.objectiveStudent,
          mini_activity: editDraft.activityStudent,
        },
      })
      setScripts((prev) => prev.map((x) => (x.id === upd.id ? upd : x)))
      setSelected(upd)
      setEditing(false)
      setEditDraft(null)
    } catch { /* ignore */ } finally {
      setSavingEdit(false)
    }
  }

  const bookingOptions = useMemo(() => bookings.slice(0, 25), [bookings])

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-6 lg:py-9">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-brand-600 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5" /> {t('nav.guiones')}
          </div>
          <h1 className="font-display text-2xl lg:text-[30px] font-bold text-slate-900 leading-tight mt-0.5">
            {t('guiones.title')}
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            {isTeacher ? t('guiones.subtitleTeacher') : t('guiones.subtitleStudent')}
          </p>
        </div>
        {isTeacher && (
          <button
            onClick={() => setFormOpen((v) => !v)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-soft shrink-0"
          >
            <Plus className="w-4 h-4" /> {t('guiones.createTitle')}
          </button>
        )}
      </div>

      {/* Formulario generador (solo profesor) */}
      {isTeacher && formOpen && (
        <form onSubmit={onCreate} className="mb-6 rounded-2xl bg-white ring-1 ring-slate-200 p-4 sm:p-5 shadow-soft space-y-4">
          <div className="flex items-center justify-between">
            <div className="font-display font-bold text-[16px] text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brand-600" /> {t('guiones.createTitle')}
            </div>
            <button type="button" onClick={() => setFormOpen(false)} className="text-slate-400 hover:text-slate-600 p-1">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div>
                <label className="text-[11.5px] font-bold text-slate-600">{t('guiones.topicLabel')}</label>
                <textarea
                  required
                  rows={2}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder={t('guiones.topicPh')}
                  className="mt-1 w-full rounded-xl bg-slate-50 ring-1 ring-slate-200 p-3 text-base sm:text-sm outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="text-[11.5px] font-bold text-slate-600">{t('guiones.extraLabel')}</label>
                <input
                  value={extraNotes}
                  onChange={(e) => setExtraNotes(e.target.value)}
                  placeholder={t('guiones.extraPh')}
                  className="mt-1 w-full rounded-xl bg-slate-50 ring-1 ring-slate-200 px-3 py-2.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11.5px] font-bold text-slate-600">{t('guiones.studentLabel')}</label>
                  <select
                    value={studentId}
                    onChange={(e) => {
                      setStudentId(e.target.value)
                      const stu = students.find((s) => String(s.id) === e.target.value)
                      if (stu?.level && LEVELS.includes(stu.level.toUpperCase())) setLevel(stu.level.toUpperCase())
                    }}
                    className="mt-1 w-full rounded-xl bg-slate-50 ring-1 ring-slate-200 px-3 py-2.5 text-base sm:text-sm"
                  >
                    <option value="">{t('guiones.anyStudent')}</option>
                    {students.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.level || 'A1'})</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11.5px] font-bold text-slate-600">{t('guiones.bookingLabel')}</label>
                  <select
                    value={bookingId}
                    onChange={(e) => onPickBooking(e.target.value)}
                    className="mt-1 w-full rounded-xl bg-slate-50 ring-1 ring-slate-200 px-3 py-2.5 text-base sm:text-sm"
                  >
                    <option value="">{t('guiones.noBooking')}</option>
                    {bookingOptions.map((b) => (
                      <option key={b.id} value={b.id}>{b.student_name} · {b.when} ({b.type})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 items-center">
                <div>
                  <div className="text-[11px] font-bold text-slate-500 mb-1">{t('guiones.levelLabel')}</div>
                  <div className="flex gap-1">
                    {LEVELS.map((l) => (
                      <button
                        type="button"
                        key={l}
                        onClick={() => setLevel(l)}
                        className={`min-h-[36px] px-2.5 rounded-lg text-[12px] font-bold ${
                          level === l ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-bold text-slate-500 mb-1">{t('guiones.durationLabel')}</div>
                  <div className="flex gap-1">
                    {DURATIONS.map((d) => (
                      <button
                        type="button"
                        key={d}
                        onClick={() => setDuration(d)}
                        className={`min-h-[36px] px-2.5 rounded-lg text-[12px] font-bold ${
                          duration === d ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {d}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-[12.5px] text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={shareNew} onChange={(e) => setShareNew(e.target.checked)} className="w-4 h-4 accent-brand-600" />
                  {t('guiones.shareToggle')}
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={aiImgNew} onChange={(e) => setAiImgNew(e.target.checked)} className="w-4 h-4 accent-brand-600" />
                  {t('guiones.aiImageToggle')}
                </label>
              </div>
            </div>
          </div>

          {genError && <div className="text-[12.5px] font-semibold text-coral-600 bg-coral-50 ring-1 ring-coral-200 rounded-xl px-3 py-2">{genError}</div>}

          <div className="flex justify-end">
            <button
              disabled={generating || !topic.trim()}
              className="min-h-[48px] w-full sm:w-auto px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-[13.5px] font-bold flex items-center justify-center gap-2 shadow-soft disabled:opacity-60"
            >
              <Sparkles className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} />
              {generating ? t('guiones.generating') : t('guiones.generateBtn')}
            </button>
          </div>
        </form>
      )}

      {/* Cuerpo principal: biblioteca izquierda + visor/editor derecho */}
      <div className="grid lg:grid-cols-[310px_1fr] gap-5 items-start">
        {/* Lista de guiones */}
        <aside className="rounded-2xl bg-white ring-1 ring-slate-100 shadow-soft p-3.5 space-y-2.5 min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 px-1">
            {t('guiones.listTitle')} ({scripts.length})
          </div>
          {loading ? (
            <div className="text-sm text-slate-400 py-8 text-center">{t('common.loading')}</div>
          ) : scripts.length === 0 ? (
            <div className="text-[13px] text-slate-400 py-6 px-2 text-center">
              {isTeacher ? t('guiones.emptyTeacher') : t('guiones.emptyStudent')}
            </div>
          ) : (
            <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-0.5">
              {scripts.map((sc) => {
                const active = selected?.id === sc.id
                return (
                  <button
                    key={sc.id}
                    onClick={() => selectScript(sc)}
                    className={`w-full text-left rounded-xl p-2 flex items-center gap-3 transition-colors ring-1 ${
                      active ? 'bg-brand-50 ring-brand-300' : 'bg-white ring-slate-100 hover:bg-slate-50'
                    }`}
                  >
                    {sc.image_url && (
                      <img
                        src={sc.image_url}
                        alt={sc.title}
                        className="w-20 h-12 rounded-lg object-cover bg-slate-100 shrink-0"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-bold text-slate-900 truncate">{sc.title}</div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {sc.level} · {sc.duration_min}m{sc.student_name ? ` · ${sc.student_name}` : ''}
                      </div>
                      {isTeacher && (
                        <span className={`inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.5 rounded mt-1 ${
                          sc.share_with_student ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {sc.share_with_student ? t('guiones.sharedBadge') : t('guiones.privateBadge')}
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </aside>

        {/* Detalle seleccionado */}
        <section className="min-w-0 space-y-4">
          {selected ? (
            <>
              {/* Portada única + metadata */}
              <div className="rounded-2xl bg-white ring-1 ring-slate-100 shadow-soft overflow-hidden">
                <div className="relative aspect-[16/7] min-h-[160px] bg-slate-900 overflow-hidden">
                  {selected.image_url && (
                    <img src={selected.image_url} alt={selected.title} className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="p-4 sm:p-5 bg-white">
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-brand-600 text-white">
                      {selected.level} · {selected.duration_min} min
                    </span>
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 flex items-center gap-1">
                      <ImageIcon className="w-3 h-3" />
                      {selected.image_source === 'gemini' ? t('guiones.imgAiBadge') : t('guiones.imgSvgBadge')}
                    </span>
                    <span className="text-[12px] font-medium text-slate-500">
                      {selected.student_name || t('guiones.anyStudent')}
                      {selected.booking_when ? ` · ${selected.booking_when}` : ''}
                    </span>
                  </div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 leading-tight">{selected.title}</h2>
                  <p className="text-[12.5px] text-slate-500 mt-1">{selected.topic}</p>
                </div>

                {/* Barra de acciones */}
                <div className="p-3.5 sm:p-4 flex flex-wrap items-center gap-2 border-t border-slate-100">
                  {isTeacher && (
                    <>
                      <button
                        onClick={toggleShare}
                        className={`min-h-[40px] px-3 py-1.5 rounded-xl text-[12px] font-bold flex items-center gap-1.5 ring-1 ${
                          selected.share_with_student
                            ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                            : 'bg-slate-50 text-slate-600 ring-slate-200'
                        }`}
                      >
                        {selected.share_with_student ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        {selected.share_with_student ? t('guiones.sharedBadge') : t('guiones.privateBadge')}
                      </button>

                      <button
                        onClick={() => onRegenerateImg(true)}
                        disabled={regenBusy}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl text-[12px] font-bold bg-brand-50 text-brand-700 ring-1 ring-brand-200 hover:bg-brand-100 flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${regenBusy ? 'animate-spin' : ''}`} />
                        {regenBusy ? t('guiones.regeneratingImg') : t('guiones.regenAi')}
                      </button>

                      <button
                        onClick={() => setPromptOpen((v) => !v)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl text-[12px] font-semibold bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                      >
                        {t('guiones.editPrompt')}
                      </button>

                      <button
                        onClick={onSendMemory}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl text-[12px] font-bold bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 flex items-center gap-1.5"
                      >
                        {memDone ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Brain className="w-3.5 h-3.5 text-brand-600" />}
                        {memDone ? t('guiones.sentMemory') : t('guiones.sendMemory')}
                      </button>

                      <button
                        onClick={editing ? () => setEditing(false) : startEdit}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl text-[12px] font-semibold bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 flex items-center gap-1.5"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> {t('guiones.editBtn')}
                      </button>
                    </>
                  )}

                  {selected.booking_id && (
                    <Link
                      to={`/aula/${selected.booking_id}`}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl text-[12px] font-bold bg-brand-600 text-white hover:bg-brand-700 flex items-center gap-1.5 ml-auto"
                    >
                      <Video className="w-3.5 h-3.5" /> {t('guiones.enterAula')}
                    </Link>
                  )}

                  {isTeacher && (
                    <button
                      onClick={onDelete}
                      title={t('guiones.deleteBtn')}
                      className="min-h-[40px] px-2.5 py-1.5 rounded-xl text-[12px] text-slate-400 hover:text-coral-600 hover:bg-coral-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {isTeacher && promptOpen && (
                  <div className="px-4 pb-4 pt-1 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row gap-2">
                    <input
                      value={promptDraft}
                      onChange={(e) => setPromptDraft(e.target.value)}
                      className="flex-1 rounded-xl bg-white ring-1 ring-slate-200 px-3 py-2 text-base sm:text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => onRegenerateImg(true)}
                      disabled={regenBusy}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-brand-600 text-white text-xs font-bold"
                    >
                      {t('guiones.regenAi')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRegenerateImg(false)}
                      disabled={regenBusy}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white ring-1 ring-slate-200 text-slate-700 text-xs font-semibold"
                    >
                      {t('guiones.regenSvg')}
                    </button>
                  </div>
                )}
              </div>

              {/* Editor rápido inline (cuando está activado) */}
              {isTeacher && editing && editDraft && (
                <div className="rounded-2xl bg-white ring-2 ring-brand-300 p-4 space-y-3 shadow-soft">
                  <div>
                    <label className="text-[11px] font-bold text-slate-500">Título</label>
                    <input
                      value={editDraft.title}
                      onChange={(e) => setEditDraft((d) => ({ ...d, title: e.target.value }))}
                      className="mt-1 w-full rounded-xl bg-slate-50 ring-1 ring-slate-200 px-3 py-2 text-base sm:text-sm"
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-coral-600">{t('guiones.tabTeacher')} · {t('guiones.objectiveLabel')}</label>
                      <textarea
                        rows={2}
                        value={editDraft.objectiveTeacher}
                        onChange={(e) => setEditDraft((d) => ({ ...d, objectiveTeacher: e.target.value }))}
                        className="mt-1 w-full rounded-xl bg-slate-50 ring-1 ring-slate-200 p-2.5 text-base sm:text-sm"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-brand-600">{t('guiones.tabStudent')} · {t('guiones.objectiveLabel')}</label>
                      <textarea
                        rows={2}
                        value={editDraft.objectiveStudent}
                        onChange={(e) => setEditDraft((d) => ({ ...d, objectiveStudent: e.target.value }))}
                        className="mt-1 w-full rounded-xl bg-slate-50 ring-1 ring-slate-200 p-2.5 text-base sm:text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-500">{t('guiones.planBLabel')}</label>
                      <textarea
                        rows={2}
                        value={editDraft.planB}
                        onChange={(e) => setEditDraft((d) => ({ ...d, planB: e.target.value }))}
                        className="mt-1 w-full rounded-xl bg-slate-50 ring-1 ring-slate-200 p-2.5 text-base sm:text-sm"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-500">{t('guiones.activityLabel')}</label>
                      <textarea
                        rows={2}
                        value={editDraft.activityStudent}
                        onChange={(e) => setEditDraft((d) => ({ ...d, activityStudent: e.target.value }))}
                        className="mt-1 w-full rounded-xl bg-slate-50 ring-1 ring-slate-200 p-2.5 text-base sm:text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setEditing(false)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500">
                      {t('common.close')}
                    </button>
                    <button
                      onClick={saveEdit}
                      disabled={savingEdit}
                      className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" /> {savingEdit ? t('guiones.saving') : t('guiones.saveEditBtn')}
                    </button>
                  </div>
                </div>
              )}

              {/* Pestañas Profesor / Alumno */}
              {isTeacher && (
                <div className="flex gap-1.5 p-1 rounded-xl bg-slate-200/70 w-full sm:w-fit">
                  <button
                    onClick={() => setViewTab('teacher')}
                    className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-1.5 rounded-lg text-[13px] font-bold flex items-center justify-center gap-1.5 ${
                      viewTab === 'teacher' ? 'bg-coral-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" /> {t('guiones.tabTeacher')}
                  </button>
                  <button
                    onClick={() => setViewTab('student')}
                    className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-1.5 rounded-lg text-[13px] font-bold flex items-center justify-center gap-1.5 ${
                      viewTab === 'student' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" /> {t('guiones.tabStudent')}
                  </button>
                </div>
              )}

              {isTeacher && viewTab === 'teacher' ? (
                <TeacherScriptView script={selected} />
              ) : (
                <StudentScriptView script={selected} />
              )}
            </>
          ) : null}
        </section>
      </div>
    </div>
  )
}
