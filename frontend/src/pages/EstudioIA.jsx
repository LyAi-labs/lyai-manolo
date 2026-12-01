import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Brain, Sparkles, BookOpen, FileText, StickyNote, Plus, Trash2, Check, X,
  Lightbulb, RotateCcw, Search, CheckCircle2, XCircle, History, ChevronRight,
  ChevronDown, ChevronUp, Keyboard,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth/AuthContext'
import {
  getStudyMemory, createStudySource, deleteStudySource,
  getStudyQuizzes, generateStudyQuiz, submitQuizAttempt, getStudents,
} from '../lib/api'

const KIND_META = {
  class_note: { labelKey: 'estudio.kindClassNote', cls: 'bg-brand-50 text-brand-700', icon: StickyNote },
  report: { labelKey: 'estudio.kindReport', cls: 'bg-coral-50 text-coral-600', icon: Sparkles },
  lesson: { labelKey: 'estudio.kindLesson', cls: 'bg-emerald-50 text-emerald-700', icon: BookOpen },
  note: { labelKey: 'estudio.kindNote', cls: 'bg-gold-100 text-gold-700', icon: FileText },
  script: { labelKey: 'estudio.kindScript', cls: 'bg-indigo-50 text-indigo-700', icon: FileText },
}

export default function EstudioIA() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const isTeacher = ['admin', 'teacher'].includes(user?.role)
  const [searchParams, setSearchParams] = useSearchParams()

  const requestedQuizId = Number(searchParams.get('quiz') || 0) || null
  const [students, setStudents] = useState([])
  const [selectedStudentId, setSelectedStudentId] = useState(() => {
    const q = searchParams.get('student')
    return q ? Number(q) : null
  })

  const [memory, setMemory] = useState(null)
  const [quizzes, setQuizzes] = useState([])
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [expandedId, setExpandedId] = useState(null) // preview inline de fuente
  const [srcQuery, setSrcQuery] = useState('')
  const [centerTab, setCenterTab] = useState('quiz') // quiz | memory
  const [mobilePane, setMobilePane] = useState('quiz') // sources | quiz | studio

  // Modal añadir apunte/fuente
  const [addOpen, setAddOpen] = useState(false)

  // Parámetros de generación NotebookLM
  const [qCount, setQCount] = useState(5)
  const [qMode, setQMode] = useState('opcion_multiple')
  const [qDiff, setQDiff] = useState('nivel')
  const [qFocus, setQFocus] = useState('')
  const [generating, setGenerating] = useState(false)
  const [genError, setGenError] = useState('')

  // Reproductor de cuestionario activo
  const [activeQuiz, setActiveQuiz] = useState(null)
  const [subsetIds, setSubsetIds] = useState(null)
  const [qIndex, setQIndex] = useState(0)
  const [answers, setAnswers] = useState({})
  const [showHint, setShowHint] = useState(false)
  const [fillDraft, setFillDraft] = useState('')
  const [attemptResult, setAttemptResult] = useState(null)
  const [savingAttempt, setSavingAttempt] = useState(false)

  useEffect(() => {
    if (isTeacher) {
      getStudents().then((list) => {
        setStudents(list)
        if (!selectedStudentId && list.length > 0) {
          setSelectedStudentId(list[0].id)
        }
      }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTeacher])

  const loadAll = async (sid) => {
    try {
      const [mem, qz] = await Promise.all([
        getStudyMemory(isTeacher ? sid : undefined),
        getStudyQuizzes(isTeacher ? sid : undefined),
      ])
      setMemory(mem)
      setQuizzes(qz)
      setSelectedIds(new Set((mem.sources || []).slice(0, 6).map((s) => s.id)))
      if (requestedQuizId) {
        const hit = qz.find((x) => x.id === requestedQuizId)
        if (hit) { openQuiz(hit); return }
      }
      if (!activeQuiz && qz.length > 0) {
        openQuiz(qz[0])
      }
    } catch { /* ignore */ }
  }

  useEffect(() => {
    if (isTeacher && !selectedStudentId) return
    loadAll(selectedStudentId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStudentId, isTeacher, requestedQuizId])

  function changeStudent(sid) {
    setSelectedStudentId(sid)
    setActiveQuiz(null)
    setSearchParams(sid ? { student: String(sid) } : {})
  }

  function openQuiz(quiz, onlyIds = null) {
    setActiveQuiz(quiz)
    setSubsetIds(onlyIds)
    setQIndex(0)
    setAnswers({})
    setShowHint(false)
    setFillDraft('')
    setAttemptResult(null)
    setCenterTab('quiz')
    setMobilePane('quiz')
  }

  const sources = memory?.sources || []
  const filteredSources = useMemo(() => {
    const q = srcQuery.trim().toLowerCase()
    if (!q) return sources
    return sources.filter((s) =>
      `${s.title} ${s.excerpt} ${s.level}`.toLowerCase().includes(q)
    )
  }, [sources, srcQuery])

  const toggleSource = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllSources = () => setSelectedIds(new Set(sources.map((s) => s.id)))
  const clearAllSources = () => setSelectedIds(new Set())

  async function removeSource(noteId) {
    try {
      await deleteStudySource(noteId)
      loadAll(selectedStudentId)
    } catch { /* ignore */ }
  }

  async function handleGenerate(override = null) {
    setGenerating(true)
    setGenError('')
    try {
      const quiz = await generateStudyQuiz({
        source_ids: Array.from(selectedIds),
        count: override?.count ?? qCount,
        difficulty: override?.diff ?? qDiff,
        mode: override?.mode ?? qMode,
        focus_topic: qFocus.trim() || undefined,
        student_id: isTeacher ? selectedStudentId : undefined,
      })
      setQuizzes((prev) => [quiz, ...prev])
      openQuiz(quiz)
      setQFocus('')
    } catch (e) {
      setGenError(e.message || t('estudio.genError'))
    } finally {
      setGenerating(false)
    }
  }

  const playQuestions = useMemo(() => {
    if (!activeQuiz) return []
    const all = activeQuiz.questions || []
    if (!subsetIds) return all
    return all.filter((q) => subsetIds.includes(q.id))
  }, [activeQuiz, subsetIds])

  const currentQ = playQuestions[qIndex] || null
  const currentAns = currentQ ? answers[currentQ.id] : null

  const norm = (s) => (s || '').trim().toLowerCase().replace(/[¿?¡!.,;:«»"']/g, '').replace(/\s+/g, ' ')

  function answerMcq(choiceIdx) {
    if (!currentQ || currentAns?.checked) return
    const correct = choiceIdx === currentQ.correct_index
    setAnswers((prev) => ({ ...prev, [currentQ.id]: { choice_index: choiceIdx, checked: true, correct } }))
  }

  function answerFill(e) {
    e.preventDefault()
    if (!currentQ || currentAns?.checked || !fillDraft.trim()) return
    const ok = (currentQ.accepted_answers || []).some((a) => norm(a) === norm(fillDraft))
    setAnswers((prev) => ({ ...prev, [currentQ.id]: { text: fillDraft.trim(), checked: true, correct: ok } }))
  }

  function nextQuestion() {
    if (qIndex < playQuestions.length - 1) {
      setQIndex((i) => i + 1)
      setShowHint(false)
      setFillDraft('')
    }
  }

  // Atajos de teclado (1-4 para responder, Enter para avanzar)
  useEffect(() => {
    if (centerTab !== 'quiz' || !currentQ) return undefined
    const onKey = (e) => {
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (currentQ.type === 'mcq' && !currentAns?.checked && ['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number(e.key) - 1
        if (idx < (currentQ.options || []).length) {
          e.preventDefault()
          answerMcq(idx)
        }
      } else if (e.key === 'Enter' && currentAns?.checked && qIndex < playQuestions.length - 1) {
        e.preventDefault()
        nextQuestion()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerTab, currentQ, currentAns, qIndex, playQuestions.length])

  const answeredCount = playQuestions.filter((q) => answers[q.id]?.checked).length
  const correctCount = playQuestions.filter((q) => answers[q.id]?.correct).length
  const failedIds = playQuestions.filter((q) => answers[q.id]?.checked && !answers[q.id]?.correct).map((q) => q.id)
  const allAnswered = playQuestions.length > 0 && answeredCount === playQuestions.length

  async function saveAttempt() {
    if (!activeQuiz || savingAttempt) return
    setSavingAttempt(true)
    try {
      const payload = (activeQuiz.questions || []).map((q) => {
        const a = answers[q.id] || {}
        return { question_id: q.id, choice_index: a.choice_index, text: a.text }
      })
      const res = await submitQuizAttempt(activeQuiz.id, payload)
      setAttemptResult(res)
      getStudyQuizzes(isTeacher ? selectedStudentId : undefined).then(setQuizzes).catch(() => {})
    } catch { /* ignore */ } finally {
      setSavingAttempt(false)
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-5 lg:py-8">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-brand-600 text-white grid place-items-center shadow-soft"><Brain className="w-4 h-4" /></span>
            <h1 className="font-display text-2xl lg:text-[28px] font-bold text-slate-900 leading-none">{t('estudio.title')}</h1>
          </div>
          <p className="text-slate-500 text-sm mt-1.5">{t('estudio.subtitle')}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isTeacher && students.length > 0 && (
            <select
              value={selectedStudentId || ''}
              onChange={(e) => changeStudent(Number(e.target.value))}
              className="h-10 rounded-xl bg-white ring-1 ring-slate-200 px-3 text-[13px] font-semibold text-slate-700 outline-none focus:ring-brand-400"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.level || 'A1'})</option>
              ))}
            </select>
          )}
          <button
            onClick={() => setAddOpen(true)}
            className="h-10 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-[13px] font-bold flex items-center gap-1.5 shadow-soft"
          >
            <Plus className="w-4 h-4" /> {t('estudio.addSource')}
          </button>
        </div>
      </div>

      {/* Selector móvil de columnas */}
      <div className="lg:hidden grid grid-cols-3 bg-white rounded-xl ring-1 ring-slate-200 p-1 mb-4 text-[12px] font-bold">
        {[
          ['sources', `${t('estudio.colSources')} (${selectedIds.size})`],
          ['quiz', t('estudio.colWorkspace')],
          ['studio', t('estudio.colStudio')],
        ].map(([k, label]) => (
          <button key={k} onClick={() => setMobilePane(k)} className={`py-2 rounded-lg ${mobilePane === k ? 'bg-brand-600 text-white' : 'text-slate-500'}`}>
            {label}
          </button>
        ))}
      </div>

      {/* 3 Columnas estilo NotebookLM */}
      <div className="grid lg:grid-cols-12 gap-4 items-start">
        {/* COLUMNA 1: FUENTES / MEMORIA (con preview expandible inline) */}
        <section className={`lg:col-span-3 rounded-2xl bg-white ring-1 ring-slate-200/80 shadow-soft p-4 ${mobilePane !== 'sources' ? 'hidden lg:block' : ''}`}>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[11.5px] font-extrabold uppercase tracking-wide text-slate-500 tnum">
              {t('estudio.colSources')} ({selectedIds.size}/{sources.length})
            </h2>
            <div className="flex gap-2 text-[11px] font-bold">
              <button onClick={selectAllSources} className="text-brand-600 hover:underline">{t('estudio.all')}</button>
              <button onClick={clearAllSources} className="text-slate-400 hover:underline">{t('estudio.none')}</button>
            </div>
          </div>

          <div className="relative mb-3">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={srcQuery}
              onChange={(e) => setSrcQuery(e.target.value)}
              placeholder={t('estudio.searchSources')}
              className="w-full pl-8 pr-3 h-9 rounded-xl bg-slate-50 ring-1 ring-slate-200 text-[12px] outline-none focus:ring-brand-400"
            />
          </div>

          <div className="space-y-2 max-h-[560px] overflow-y-auto pr-0.5">
            {filteredSources.length === 0 ? (
              <div className="rounded-xl ring-1 ring-dashed ring-slate-200 p-4 text-center text-[12px] text-slate-400">
                {t('estudio.noSources')}
              </div>
            ) : (
              filteredSources.map((s) => {
                const km = KIND_META[s.kind] || KIND_META.note
                const checked = selectedIds.has(s.id)
                const expanded = expandedId === s.id
                return (
                  <div key={s.id} className={`rounded-xl p-2.5 ring-1 transition-colors ${checked ? 'bg-brand-50/50 ring-brand-200' : 'bg-white ring-slate-200/70 hover:ring-slate-300'}`}>
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSource(s.id)}
                        className="mt-1 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                      />
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => setExpandedId(expanded ? null : s.id)}
                          className="w-full text-left flex items-start justify-between gap-1"
                        >
                          <span className="text-[12.5px] font-bold text-slate-800 leading-snug line-clamp-2">{s.title}</span>
                          {expanded ? <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />}
                        </button>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-full ${km.cls}`}>{t(km.labelKey)}</span>
                          {s.date && <span className="text-[10px] text-slate-400 tnum">{s.date}</span>}
                        </div>
                      </div>
                      {s.deletable && s.note_id && (
                        <button onClick={() => removeSource(s.note_id)} className="text-slate-300 hover:text-coral-600 p-0.5" title={t('common.delete')}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {expanded && (
                      <div className="mt-2 pt-2 border-t border-slate-200/70 text-[11.5px] text-slate-600 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto ui-enter">
                        {s.full_text}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </section>

        {/* COLUMNA 2: CUESTIONARIO INTERACTIVO / MEMORIA CONSOLIDADA */}
        <section className={`lg:col-span-6 rounded-2xl bg-white ring-1 ring-slate-200/80 shadow-soft p-5 min-w-0 ${mobilePane !== 'quiz' ? 'hidden lg:block' : ''}`}>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl mb-4 text-[12.5px] font-bold">
            <button onClick={() => setCenterTab('quiz')} className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-1.5 ${centerTab === 'quiz' ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500'}`}>
              <Sparkles className="w-3.5 h-3.5" /> {t('estudio.tabQuiz')}
            </button>
            <button onClick={() => setCenterTab('memory')} className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-1.5 ${centerTab === 'memory' ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500'}`}>
              <BookOpen className="w-3.5 h-3.5" /> {t('estudio.tabMemory')} ({sources.length})
            </button>
          </div>

          {centerTab === 'memory' ? (
            <div className="space-y-3 max-h-[580px] overflow-y-auto pr-1">
              {sources.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-sm">{t('estudio.noSources')}</div>
              ) : (
                sources.map((s) => {
                  const km = KIND_META[s.kind] || KIND_META.note
                  return (
                    <article key={s.id} className="rounded-xl ring-1 ring-slate-200/80 p-4 bg-slate-50/50">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h3 className="text-[14px] font-extrabold text-slate-800">{s.title}</h3>
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${km.cls}`}>{t(km.labelKey)}</span>
                          {s.date && <span className="text-[11px] text-slate-400 tnum">{s.date}</span>}
                        </div>
                      </div>
                      <pre className="mt-2 text-[12.5px] text-slate-600 whitespace-pre-wrap font-sans leading-relaxed">{s.full_text}</pre>
                    </article>
                  )
                })
              )}
            </div>
          ) : !activeQuiz ? (
            <div className="rounded-2xl bg-slate-50/70 ring-1 ring-slate-200/70 p-6 sm:p-8 text-left">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-600">
                <Sparkles className="w-3.5 h-3.5" /> {t('estudio.studioTitle')}
              </div>
              <h3 className="font-display text-xl font-bold text-slate-900 mt-1.5">{t('estudio.emptyQuizTitle')}</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{t('estudio.emptyQuizSub')}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  onClick={() => handleGenerate()}
                  disabled={generating || selectedIds.size === 0}
                  className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50 shadow-soft"
                >
                  <Sparkles className="w-4 h-4" />
                  {generating ? t('estudio.generating') : t('estudio.generateBtn')}
                </button>
              </div>
              {genError && <div className="mt-3 text-xs text-coral-600 font-semibold">{genError}</div>}
            </div>
          ) : (
            <div>
              {/* Cabecera del cuestionario */}
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="min-w-0">
                  <h2 className="text-[17px] font-extrabold text-slate-900 truncate">{activeQuiz.title}</h2>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {(activeQuiz.source_labels || []).slice(0, 3).map((lbl, i) => (
                      <span key={i} className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{lbl}</span>
                    ))}
                  </div>
                </div>
                <span className="text-[12px] font-bold px-2.5 py-1 rounded-full bg-brand-50 text-brand-700 shrink-0 tnum">
                  {answeredCount}/{playQuestions.length}
                </span>
              </div>

              {/* Barra de progreso */}
              <div className="mt-3 flex gap-1">
                {playQuestions.map((q, idx) => {
                  const a = answers[q.id]
                  const cls = a?.checked
                    ? (a.correct ? 'bg-emerald-500' : 'bg-coral-500')
                    : (idx === qIndex ? 'bg-brand-600' : 'bg-slate-200')
                  return (
                    <button key={q.id} onClick={() => { setQIndex(idx); setShowHint(false); setFillDraft('') }} className={`h-2 flex-1 rounded-full ${cls}`} />
                  )
                })}
              </div>

              {/* Pregunta activa con micro-transición */}
              {currentQ && (
                <div key={`${activeQuiz.id}-${currentQ.id}`} className="mt-4 rounded-2xl bg-slate-50/70 ring-1 ring-slate-200/80 p-4 ui-enter">
                  <div className="flex items-center justify-between text-[11px] font-bold text-brand-600 mb-2 tnum">
                    <span>{t('estudio.questionOf', { n: qIndex + 1, total: playQuestions.length })}</span>
                    {currentQ.source_label && <span className="text-slate-400 font-semibold truncate max-w-[220px]">{t('estudio.sourcePrefix')}: {currentQ.source_label}</span>}
                  </div>
                  <div className="text-[15.5px] font-extrabold text-slate-900 leading-snug whitespace-pre-line">{currentQ.prompt}</div>

                  {currentQ.type === 'mcq' ? (
                    <div className="mt-3 space-y-2">
                      {(currentQ.options || []).map((opt, idx) => {
                        const checked = currentAns?.checked
                        const isPicked = currentAns?.choice_index === idx
                        const isRight = idx === currentQ.correct_index
                        let cls = 'bg-white ring-slate-200 text-slate-800 hover:ring-brand-400'
                        if (checked) {
                          if (isRight) cls = 'bg-emerald-50 ring-emerald-400 text-emerald-900'
                          else if (isPicked) cls = 'bg-coral-50 ring-coral-400 text-coral-900'
                          else cls = 'bg-white/60 ring-slate-200 text-slate-400'
                        }
                        return (
                          <button
                            key={idx}
                            onClick={() => answerMcq(idx)}
                            disabled={checked}
                            className={`w-full text-left px-3.5 py-2.5 rounded-xl ring-1 text-[13.5px] font-semibold flex items-center justify-between gap-2 transition-colors ${cls}`}
                          >
                            <span className="flex items-baseline gap-2">
                              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{idx + 1}</span>
                              <span>{opt}</span>
                            </span>
                            {checked && isRight && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                            {checked && isPicked && !isRight && <XCircle className="w-4 h-4 text-coral-600 shrink-0" />}
                          </button>
                        )
                      })}
                    </div>
                  ) : (
                    <form onSubmit={answerFill} className="mt-3 flex gap-2">
                      <input
                        value={currentAns?.checked ? (currentAns.text || '') : fillDraft}
                        onChange={(e) => setFillDraft(e.target.value)}
                        disabled={currentAns?.checked}
                        placeholder={t('estudio.fillPlaceholder')}
                        className="flex-1 h-11 px-3.5 rounded-xl bg-white ring-1 ring-slate-200 text-[14px] outline-none focus:ring-2 focus:ring-brand-500"
                      />
                      {!currentAns?.checked && (
                        <button type="submit" className="px-4 rounded-xl bg-brand-600 text-white text-[13px] font-bold">
                          {t('estudio.checkBtn')}
                        </button>
                      )}
                    </form>
                  )}

                  {/* Pista + Siguiente */}
                  <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                    {currentQ.hint ? (
                      <button onClick={() => setShowHint((v) => !v)} className="text-[12px] font-bold text-amber-700 bg-amber-50 ring-1 ring-amber-200 px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                        <Lightbulb className="w-3.5 h-3.5" /> {showHint ? t('estudio.hideHint') : t('estudio.showHint')}
                      </button>
                    ) : <span />}

                    <div className="flex items-center gap-2 ml-auto">
                      <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] text-slate-400">
                        <Keyboard className="w-3 h-3" /> 1–4 · Enter
                      </span>
                      {currentAns?.checked && qIndex < playQuestions.length - 1 && (
                        <button onClick={nextQuestion} className="px-4 py-1.5 rounded-lg bg-brand-600 text-white text-[12.5px] font-bold flex items-center gap-1">
                          {t('estudio.nextQ')} <ChevronRight className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {showHint && currentQ.hint && (
                    <div className="mt-2.5 rounded-xl bg-amber-50 ring-1 ring-amber-200 p-3 text-[12.5px] text-amber-900 flex items-start gap-2 ui-enter">
                      <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div><strong>{t('estudio.hintLabel')}:</strong> {currentQ.hint}</div>
                    </div>
                  )}

                  {currentAns?.checked && (
                    <div className={`mt-2.5 rounded-xl p-3 text-[12.5px] ring-1 ui-enter ${currentAns.correct ? 'bg-emerald-50 ring-emerald-200 text-emerald-900' : 'bg-coral-50 ring-coral-200 text-coral-900'}`}>
                      <div className="font-bold flex items-center gap-1.5">
                        {currentAns.correct ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <XCircle className="w-4 h-4 text-coral-600 shrink-0" />}
                        <span>
                          {currentAns.correct ? t('estudio.correctMsg') : t('estudio.wrongMsg')}
                          {currentQ.type === 'fill' && !currentAns.correct && currentQ.accepted_answers?.length > 0 && (
                            <span className="ml-1 font-extrabold">({currentQ.accepted_answers[0]})</span>
                          )}
                        </span>
                      </div>
                      {currentQ.explanation && <div className="mt-1">{currentQ.explanation}</div>}
                    </div>
                  )}
                </div>
              )}

              {/* Resumen al contestar todas */}
              {allAnswered && (
                <div className="mt-4 rounded-2xl bg-brand-50 ring-1 ring-brand-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ui-enter">
                  <div>
                    <div className="text-[15px] font-extrabold text-brand-900 tnum">
                      {t('estudio.resultTitle', { score: correctCount, total: playQuestions.length, pct: Math.round((correctCount / playQuestions.length) * 100) })}
                    </div>
                    {attemptResult && (
                      <div className="text-[12px] text-emerald-700 font-semibold mt-0.5 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> {t('estudio.attemptSaved')}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {!attemptResult && !subsetIds && (
                      <button onClick={saveAttempt} disabled={savingAttempt} className="px-4 py-2 rounded-xl bg-brand-600 text-white text-[12.5px] font-bold flex items-center gap-1.5">
                        <Check className="w-4 h-4" /> {savingAttempt ? t('panel.skills.saving') : t('estudio.saveScore')}
                      </button>
                    )}
                    {failedIds.length > 0 && (
                      <button onClick={() => openQuiz(activeQuiz, failedIds)} className="px-4 py-2 rounded-xl bg-white ring-1 ring-brand-300 text-brand-700 text-[12.5px] font-bold flex items-center gap-1.5">
                        <RotateCcw className="w-3.5 h-3.5" /> {t('estudio.retryFailed', { count: failedIds.length })}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* COLUMNA 3: STUDIO GENERADOR + PRESETS + HISTORIAL */}
        <section className={`lg:col-span-3 space-y-4 ${mobilePane !== 'studio' ? 'hidden lg:block' : ''}`}>
          <div className="rounded-2xl bg-white ring-1 ring-slate-200/80 shadow-soft p-4">
            <h2 className="text-[11.5px] font-extrabold uppercase tracking-wide text-slate-500 flex items-center gap-1.5 mb-2.5">
              <Sparkles className="w-3.5 h-3.5 text-brand-600" /> {t('estudio.studioTitle')}
            </h2>

            {/* Presets rápidos en 1 clic */}
            <div className="flex flex-wrap gap-1.5 mb-3">
              <button
                type="button"
                disabled={generating || selectedIds.size === 0}
                onClick={() => handleGenerate({ count: 5, mode: 'opcion_multiple', diff: 'repaso' })}
                className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-brand-50 hover:text-brand-700 text-slate-600 disabled:opacity-50"
              >
                {t('estudio.presetQuick')}
              </button>
              <button
                type="button"
                disabled={generating || selectedIds.size === 0}
                onClick={() => handleGenerate({ count: 8, mode: 'mixto', diff: 'nivel' })}
                className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-brand-50 hover:text-brand-700 text-slate-600 disabled:opacity-50"
              >
                {t('estudio.presetLevel')}
              </button>
            </div>

            <div className="space-y-3 text-[12px]">
              <div>
                <label className="font-bold text-slate-600 block mb-1">{t('estudio.modeLabel')}</label>
                <select value={qMode} onChange={(e) => setQMode(e.target.value)} className="w-full h-9 rounded-lg bg-slate-50 ring-1 ring-slate-200 px-2.5 font-semibold">
                  <option value="opcion_multiple">{t('estudio.modeMcq')}</option>
                  <option value="mixto">{t('estudio.modeMixed')}</option>
                  <option value="huecos">{t('estudio.modeFill')}</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">{t('estudio.countLabel')}</label>
                  <select value={qCount} onChange={(e) => setQCount(Number(e.target.value))} className="w-full h-9 rounded-lg bg-slate-50 ring-1 ring-slate-200 px-2.5 font-semibold tnum">
                    {[5, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">{t('estudio.diffLabel')}</label>
                  <select value={qDiff} onChange={(e) => setQDiff(e.target.value)} className="w-full h-9 rounded-lg bg-slate-50 ring-1 ring-slate-200 px-2.5 font-semibold">
                    <option value="repaso">{t('estudio.diffEasy')}</option>
                    <option value="nivel">{t('estudio.diffLevel')}</option>
                    <option value="reto">{t('estudio.diffHard')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-600 block mb-1">{t('estudio.focusLabel')}</label>
                <input
                  value={qFocus}
                  onChange={(e) => setQFocus(e.target.value)}
                  placeholder={t('estudio.focusPlaceholder')}
                  className="w-full h-9 rounded-lg bg-slate-50 ring-1 ring-slate-200 px-2.5 outline-none focus:ring-brand-400"
                />
              </div>

              <button
                onClick={() => handleGenerate()}
                disabled={generating || selectedIds.size === 0}
                className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-[13px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                {generating ? t('estudio.generating') : t('estudio.generateBtn')}
              </button>
              {genError && <div className="text-[11px] text-coral-600 font-semibold">{genError}</div>}
            </div>
          </div>

          <div className="rounded-2xl bg-white ring-1 ring-slate-200/80 shadow-soft p-4">
            <h2 className="text-[11.5px] font-extrabold uppercase tracking-wide text-slate-500 flex items-center gap-1.5 mb-2.5 tnum">
              <History className="w-3.5 h-3.5" /> {t('estudio.historyTitle')} ({quizzes.length})
            </h2>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {quizzes.length === 0 ? (
                <div className="text-[12px] text-slate-400">{t('estudio.noQuizzes')}</div>
              ) : (
                quizzes.map((q) => (
                  <button
                    key={q.id}
                    onClick={() => openQuiz(q)}
                    className={`w-full text-left rounded-xl p-2.5 ring-1 transition-colors ${activeQuiz?.id === q.id ? 'bg-brand-50 ring-brand-300' : 'bg-slate-50/70 ring-slate-200/70 hover:ring-brand-200'}`}
                  >
                    <div className="text-[12.5px] font-bold text-slate-800 truncate">{q.title}</div>
                    <div className="flex items-center justify-between mt-1 text-[10.5px] tnum">
                      <span className="text-slate-400">{(q.questions || []).length} preg. · {(q.created_at || '').slice(0, 10)}</span>
                      {q.last_attempt && (
                        <span className="font-bold text-emerald-700">{q.last_attempt.score}/{q.last_attempt.total}</span>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Modal añadir fuente / apunte */}
      {addOpen && (
        <AddSourceModal
          isTeacher={isTeacher}
          studentId={selectedStudentId}
          onClose={() => setAddOpen(false)}
          onCreated={() => { setAddOpen(false); loadAll(selectedStudentId) }}
        />
      )}
    </div>
  )
}

function AddSourceModal({ isTeacher, studentId, onClose, onCreated }) {
  const { t } = useTranslation()
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('nota')
  const [content, setContent] = useState('')
  const [globalScope, setGlobalScope] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setErr('')
    try {
      await createStudySource({
        title: title.trim(),
        category,
        content: content.trim(),
        student_id: isTeacher ? (globalScope ? null : studentId) : undefined,
      })
      onCreated()
    } catch (ex) {
      setErr(ex.message || 'Error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl ui-enter" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <div className="text-[16px] font-extrabold text-slate-900">{t('estudio.addSourceTitle')}</div>
          <button onClick={onClose} className="text-slate-400"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="text-[12px] font-bold text-slate-600 block mb-1">{t('estudio.sourceTitleLabel')}</label>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('estudio.sourceTitlePh')} className="w-full h-10 px-3 rounded-xl ring-1 ring-slate-200 text-[13.5px]" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[12px] font-bold text-slate-600 block mb-1">{t('estudio.categoryLabel')}</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full h-10 px-3 rounded-xl ring-1 ring-slate-200 text-[13px] bg-white">
                <option value="nota">{t('estudio.catNota')}</option>
                <option value="gramatica">{t('estudio.catGram')}</option>
                <option value="vocabulario">{t('estudio.catVocab')}</option>
                <option value="lectura">{t('estudio.catLectura')}</option>
              </select>
            </div>
            {isTeacher && (
              <label className="flex items-center gap-2 pt-6 text-[12.5px] font-semibold text-slate-700">
                <input type="checkbox" checked={globalScope} onChange={(e) => setGlobalScope(e.target.checked)} />
                {t('estudio.allStudents')}
              </label>
            )}
          </div>
          <div>
            <label className="text-[12px] font-bold text-slate-600 block mb-1">{t('estudio.contentLabel')}</label>
            <textarea required rows={6} value={content} onChange={(e) => setContent(e.target.value)} placeholder={t('estudio.contentPh')} className="w-full p-3 rounded-xl ring-1 ring-slate-200 text-[13px]" />
          </div>
          {err && <div className="text-xs text-coral-600 font-semibold">{err}</div>}
          <button disabled={saving} className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-sm font-bold disabled:opacity-60">
            {saving ? t('panel.skills.saving') : t('estudio.saveSourceBtn')}
          </button>
        </form>
      </div>
    </div>
  )
}
