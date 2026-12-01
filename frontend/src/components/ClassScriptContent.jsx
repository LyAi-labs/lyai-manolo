import { Lock, Clock, AlertTriangle, PenTool, Sparkles, MessageSquareQuote, Target, PlayCircle, BookOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * Renderizador compartido de un guion de clase (vista profesor privada vs hoja compartible alumno).
 * Reutilizado en /guiones y en el cajón en vivo del /aula/:id.
 */
export function TeacherScriptView({ script, teacherScript }) {
  const { t } = useTranslation()
  const ts = teacherScript || script?.teacher_script || {}
  const blocks = Array.isArray(ts.blocks) ? ts.blocks : []
  const traps = Array.isArray(ts.common_traps) ? ts.common_traps : []
  const board = Array.isArray(ts.whiteboard_items) ? ts.whiteboard_items : []

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-coral-50 ring-1 ring-coral-200 px-3 py-2 text-[12px] font-semibold text-coral-700 flex items-center gap-2">
        <Lock className="w-4 h-4 shrink-0" />
        <span>{t('guiones.privateNotice')}</span>
      </div>

      {ts.objective && (
        <div className="rounded-2xl bg-white ring-1 ring-slate-100 p-4 shadow-soft">
          <div className="text-[10.5px] font-bold uppercase tracking-wide text-brand-600 flex items-center gap-1.5 mb-1">
            <Target className="w-3.5 h-3.5" /> {t('guiones.objectiveLabel')}
          </div>
          <p className="text-[13.5px] text-slate-800 leading-relaxed">{ts.objective}</p>
          {ts.prep_notes && (
            <div className="mt-2.5 pt-2.5 border-t border-slate-100 text-[12px] text-slate-600">
              <b className="text-slate-800">{t('guiones.prepLabel')}:</b> {ts.prep_notes}
            </div>
          )}
        </div>
      )}

      {blocks.length > 0 && (
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 flex items-center gap-1.5 mb-2">
            <Clock className="w-3.5 h-3.5" /> {t('guiones.timelineLabel')}
          </div>
          <div className="space-y-2.5">
            {blocks.map((b, i) => (
              <div key={i} className="rounded-2xl bg-white ring-1 ring-slate-100 p-3.5 shadow-soft">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-coral-50 text-coral-700 ring-1 ring-coral-200">
                    {b.time_range}
                  </span>
                  <span className="text-[13.5px] font-bold text-slate-900">{b.phase}</span>
                </div>
                <div className="grid gap-1.5 text-[12.5px] text-slate-700">
                  {b.teacher_says && (
                    <div><b className="text-brand-700">{t('guiones.teacherSays')}:</b> {b.teacher_says}</div>
                  )}
                  {b.student_does && (
                    <div><b className="text-emerald-700">{t('guiones.studentDoes')}:</b> {b.student_does}</div>
                  )}
                  {b.tips && (
                    <div className="text-[11.5px] text-slate-500 bg-slate-50 rounded-lg px-2.5 py-1.5 mt-0.5">
                      <b>{t('guiones.didacticTip')}:</b> {b.tips}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-3">
        {traps.length > 0 && (
          <div className="rounded-2xl bg-amber-50/70 ring-1 ring-amber-200 p-4">
            <div className="text-[11px] font-bold uppercase tracking-wide text-amber-700 flex items-center gap-1.5 mb-2">
              <AlertTriangle className="w-3.5 h-3.5" /> {t('guiones.trapsLabel')}
            </div>
            <ul className="space-y-1.5 text-[12.5px] text-amber-900 list-disc pl-4">
              {traps.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          </div>
        )}

        {board.length > 0 && (
          <div className="rounded-2xl bg-brand-50/60 ring-1 ring-brand-100 p-4">
            <div className="text-[11px] font-bold uppercase tracking-wide text-brand-700 flex items-center gap-1.5 mb-2">
              <PenTool className="w-3.5 h-3.5" /> {t('guiones.boardLabel')}
            </div>
            <ul className="space-y-1.5 text-[12.5px] text-slate-800 list-disc pl-4">
              {board.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          </div>
        )}
      </div>

      {ts.plan_b && (
        <div className="rounded-2xl bg-slate-100/80 ring-1 ring-slate-200 p-4 text-[12.5px] text-slate-700">
          <div className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5 mb-1">
            <Sparkles className="w-3.5 h-3.5" /> {t('guiones.planBLabel')}
          </div>
          {ts.plan_b}
        </div>
      )}
    </div>
  )
}

export function StudentScriptView({ script, studentScript }) {
  const { t } = useTranslation()
  const ss = studentScript || script?.student_script || {}
  const phrases = Array.isArray(ss.key_phrases) ? ss.key_phrases : []

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-gradient-to-br from-brand-50 to-white ring-1 ring-brand-100 p-4 shadow-soft">
        {ss.headline && (
          <div className="font-display text-[18px] font-bold text-slate-900">{ss.headline}</div>
        )}
        {ss.objective && (
          <div className="mt-1.5 text-[13.5px] text-slate-700 leading-relaxed">
            <b className="text-brand-700">{t('guiones.objectiveLabel')}:</b> {ss.objective}
          </div>
        )}
      </div>

      {ss.warm_up && (
        <div className="rounded-2xl bg-white ring-1 ring-slate-100 p-4 shadow-soft">
          <div className="text-[10.5px] font-bold uppercase tracking-wide text-emerald-600 flex items-center gap-1.5 mb-1">
            <PlayCircle className="w-3.5 h-3.5" /> {t('guiones.warmupLabel')}
          </div>
          <p className="text-[13px] text-slate-700 leading-relaxed">{ss.warm_up}</p>
        </div>
      )}

      {phrases.length > 0 && (
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 flex items-center gap-1.5 mb-2">
            <MessageSquareQuote className="w-3.5 h-3.5" /> {t('guiones.phrasesLabel')}
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            {phrases.map((p, i) => (
              <div key={i} className="rounded-xl bg-white ring-1 ring-slate-200/80 p-3 shadow-soft">
                <div className="text-[13.5px] font-bold text-brand-700">{p.fr}</div>
                <div className="text-[12px] text-slate-500 mt-0.5">{p.es}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {ss.mini_activity && (
        <div className="rounded-2xl bg-white ring-1 ring-slate-100 p-4 shadow-soft">
          <div className="text-[10.5px] font-bold uppercase tracking-wide text-brand-600 flex items-center gap-1.5 mb-1">
            <Sparkles className="w-3.5 h-3.5" /> {t('guiones.activityLabel')}
          </div>
          <p className="text-[13px] text-slate-700 leading-relaxed">{ss.mini_activity}</p>
        </div>
      )}

      {ss.homework_hint && (
        <div className="rounded-2xl bg-gold-100/70 ring-1 ring-gold-400/30 p-4">
          <div className="text-[10.5px] font-bold uppercase tracking-wide text-gold-600 flex items-center gap-1.5 mb-1">
            <BookOpen className="w-3.5 h-3.5" /> {t('guiones.homeworkLabel')}
          </div>
          <p className="text-[13px] text-slate-700 leading-relaxed">{ss.homework_hint}</p>
        </div>
      )}
    </div>
  )
}
