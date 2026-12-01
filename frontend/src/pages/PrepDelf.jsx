import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Award, Headphones, BookOpen, PenTool, Mic, Sparkles, Clock, CheckCircle2, ArrowRight, CalendarPlus,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth/AuthContext'
import { getDelfStats, generateDelfQuiz } from '../lib/api'

// Especificaciones oficiales France Éducation international (datos curriculares reales, 0 métricas inventadas).
const DELF_SPECS = {
  A1: {
    totalMin: '~80 min',
    epreuves: [
      { key: 'oral_comp', icon: Headphones, min: '~20 min', pts: 25 },
      { key: 'written_comp', icon: BookOpen, min: '30 min', pts: 25 },
      { key: 'written_prod', icon: PenTool, min: '30 min', pts: 25 },
      { key: 'oral_prod', icon: Mic, min: '5–7 min', pts: 25 },
    ],
  },
  A2: {
    totalMin: '~100 min',
    epreuves: [
      { key: 'oral_comp', icon: Headphones, min: '~25 min', pts: 25 },
      { key: 'written_comp', icon: BookOpen, min: '30 min', pts: 25 },
      { key: 'written_prod', icon: PenTool, min: '45 min', pts: 25 },
      { key: 'oral_prod', icon: Mic, min: '6–8 min', pts: 25 },
    ],
  },
  B1: {
    totalMin: '~115 min',
    epreuves: [
      { key: 'oral_comp', icon: Headphones, min: '~25 min', pts: 25 },
      { key: 'written_comp', icon: BookOpen, min: '45 min', pts: 25 },
      { key: 'written_prod', icon: PenTool, min: '45 min', pts: 25 },
      { key: 'oral_prod', icon: Mic, min: '15 min', pts: 25 },
    ],
  },
  B2: {
    totalMin: '~150 min',
    epreuves: [
      { key: 'oral_comp', icon: Headphones, min: '~30 min', pts: 25 },
      { key: 'written_comp', icon: BookOpen, min: '60 min', pts: 25 },
      { key: 'written_prod', icon: PenTool, min: '60 min', pts: 25 },
      { key: 'oral_prod', icon: Mic, min: '20 min', pts: 25 },
    ],
  },
}

const LEVELS = ['A1', 'A2', 'B1', 'B2']

export default function PrepDelf() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const navigate = useNavigate()
  const defaultLvl = LEVELS.includes(user?.level) ? user.level : 'A1'

  const [level, setLevel] = useState(defaultLvl)
  const [stats, setStats] = useState(null)
  const [busySkill, setBusySkill] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    getDelfStats().then(setStats).catch(() => {})
  }, [])

  async function launchDrill(skill) {
    if (busySkill) return
    setBusySkill(skill)
    setErr('')
    try {
      const quiz = await generateDelfQuiz({ level, skill, count: 5 })
      navigate(`/estudio?quiz=${quiz.id}`)
    } catch (e) {
      setErr(e.message || t('delf.genError'))
    } finally {
      setBusySkill(null)
    }
  }

  const spec = DELF_SPECS[level]
  const completedCount = stats?.completed_count ?? 0
  const recentQuizzes = stats?.quizzes || []

  return (
    <div className="max-w-6xl mx-auto px-5 lg:px-10 py-6 lg:py-10 space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-600">
            <Award className="w-4 h-4" /> France Éducation international
          </div>
          <h1 className="font-display text-2xl lg:text-[32px] font-bold text-slate-900 leading-tight mt-1">
            {t('delf.title')}
          </h1>
          <p className="text-slate-500 text-sm mt-1.5 max-w-2xl">{t('delf.subtitle')}</p>
        </div>

        {/* Selector de nivel oficial */}
        <div className="inline-flex bg-white ring-1 ring-slate-200 p-1 rounded-xl gap-1 shrink-0 self-start">
          {LEVELS.map((l) => (
            <button
              key={l}
              onClick={() => setLevel(l)}
              className={`px-3.5 py-1.5 rounded-lg text-[13px] font-bold transition-colors ${
                level === l ? 'bg-brand-600 text-white shadow-soft' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* Regla de evaluación real + simulacros completados */}
      <div className="grid sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white ring-1 ring-slate-200/80 p-4 shadow-soft">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{t('delf.passRuleTitle')}</div>
          <div className="text-xl font-black text-slate-900 tnum mt-1">50 / 100 pts</div>
          <div className="text-[12px] text-slate-500 mt-0.5">{t('delf.passRuleSub')}</div>
        </div>
        <div className="rounded-2xl bg-white ring-1 ring-slate-200/80 p-4 shadow-soft">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{t('delf.durationTitle', { level })}</div>
          <div className="text-xl font-black text-brand-600 tnum mt-1">{spec.totalMin}</div>
          <div className="text-[12px] text-slate-500 mt-0.5">{t('delf.durationSub')}</div>
        </div>
        <div className="rounded-2xl bg-white ring-1 ring-slate-200/80 p-4 shadow-soft flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{t('delf.completedTitle')}</div>
            <div className="text-xl font-black text-emerald-600 tnum mt-1">{completedCount}</div>
            <div className="text-[12px] text-slate-500 mt-0.5">{t('delf.completedSub')}</div>
          </div>
          <button
            onClick={() => launchDrill('mix')}
            disabled={!!busySkill}
            className="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-[12px] font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-60"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {busySkill === 'mix' ? t('estudio.generating') : t('delf.mixBtn')}
          </button>
        </div>
      </div>

      {err && (
        <div className="rounded-xl bg-coral-50 ring-1 ring-coral-200 text-coral-700 text-[13px] px-4 py-2.5 font-semibold">
          {err}
        </div>
      )}

      {/* Las 4 épreuves oficiales */}
      <div className="grid md:grid-cols-2 gap-4 ui-enter" key={level}>
        {spec.epreuves.map(({ key, icon: Icon, min, pts }) => (
          <div key={key} className="rounded-2xl bg-white ring-1 ring-slate-200/80 p-5 shadow-soft flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-600 grid place-items-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-[16px] font-extrabold text-slate-900">{t(`delf.skills.${key}.name`)}</h2>
                    <div className="text-[12px] text-slate-400 flex items-center gap-2 mt-0.5 tnum">
                      <span className="font-bold text-brand-600">{pts} pts</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {min}</span>
                    </div>
                  </div>
                </div>
              </div>
              <p className="text-[13px] text-slate-600 mt-3 leading-relaxed">
                {t(`delf.skills.${key}.desc_${level}`)}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => launchDrill(key)}
                disabled={!!busySkill}
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {busySkill === key ? t('estudio.generating') : t('delf.practiceBtn')}
              </button>

              {key === 'oral_prod' && (
                <Link
                  to="/reservar"
                  className="px-3.5 py-2 rounded-xl bg-coral-50 ring-1 ring-coral-200 text-coral-700 hover:bg-coral-100 text-[12px] font-bold inline-flex items-center gap-1.5"
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  {t('delf.bookOral')}
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Simulacros reales generados o completados */}
      <div className="rounded-2xl bg-white ring-1 ring-slate-200/80 p-5 shadow-soft">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-[14px] font-extrabold text-slate-800">{t('delf.historyTitle')}</h3>
          <Link to="/estudio" className="text-[12.5px] font-bold text-brand-600 hover:underline inline-flex items-center gap-1">
            {t('delf.openEstudio')} <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        {recentQuizzes.length === 0 ? (
          <div className="rounded-xl ring-1 ring-dashed ring-slate-200 p-5 text-center text-[13px] text-slate-400">
            {t('delf.historyEmpty')}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {recentQuizzes.map((q) => (
              <Link
                key={q.id}
                to={`/estudio?quiz=${q.id}`}
                className="rounded-xl ring-1 ring-slate-200 hover:ring-brand-300 bg-slate-50/60 p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-slate-800 truncate">{q.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 tnum">
                    {(q.questions || []).length} preg. · {(q.created_at || '').slice(0, 10)}
                  </div>
                </div>
                {q.last_attempt ? (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 inline-flex items-center gap-1 shrink-0 tnum">
                    <CheckCircle2 className="w-3 h-3" /> {q.last_attempt.score}/{q.last_attempt.total}
                  </span>
                ) : (
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                )}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
