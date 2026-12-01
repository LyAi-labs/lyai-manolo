import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  PhoneOff, Mic, MicOff, Video, VideoOff, Hand, Camera, Circle,
  Volume2, BookOpen, SquareStack, PenTool, MonitorUp, MonitorOff, Columns2,
  Clock, Users, X, Brain, Save, Check, MessageSquare, StickyNote, Activity, Lock,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  getAula, getAulaWsTicket, getSessionNotes, saveSessionNotes, getStudyMemory,
} from '../lib/api'
import { useAuth } from '../auth/AuthContext'
import AulaVideo from '../components/AulaVideo'

const AulaBoard = lazy(() => import('../components/AulaBoard'))
const AulaChat = lazy(() => import('../components/AulaChat'))

// Flashcards de la Unidad 1 con slugs reales en minúscula (8/8 .ogg verificados en disco · M-01).
const FLASHCARDS = [
  { fr: 'Bonjour', es: 'Buenos días / Hola', emoji: '🤝', audio: '/audio/vocab/f02368945726.ogg' },
  { fr: 'Salut', es: 'Hola (informal)', emoji: '👋', audio: '/audio/vocab/3ed7dceaf266.ogg' },
  { fr: 'Bonsoir', es: 'Buenas tardes / noches', emoji: '🌆', audio: '/audio/vocab/b9a6d02f6894.ogg' },
  { fr: 'Au revoir', es: 'Adiós', emoji: '✋', audio: '/audio/vocab/9f1c99e34b6e.ogg' },
  { fr: 'Merci', es: 'Gracias', emoji: '🙏', audio: '/audio/vocab/8e105cee0ab7.ogg' },
  { fr: "Je m'appelle", es: 'Me llamo…', emoji: '🙋', audio: '/audio/vocab/644147fc01e3.ogg' },
  { fr: "Comment tu t'appelles ?", es: '¿Cómo te llamas?', emoji: '❓', audio: '/audio/vocab/36a1a1f0e560.ogg' },
  { fr: "S'il vous plaît", es: 'Por favor', emoji: '🙏', audio: '/audio/vocab/d3aa362aa1cd.ogg' },
]

const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

function ScreenStage({ stream, label, isLocal, onStop }) {
  const { t } = useTranslation()
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream || null
  }, [stream])

  if (!stream) {
    return (
      <div className="w-full h-full rounded-xl bg-slate-900 text-slate-300 flex flex-col items-center justify-center p-6 text-center">
        <MonitorUp className="w-9 h-9 text-brand-400 mb-3" />
        <div className="text-[14px] font-bold text-white">{t('aula.screenEmptyTitle')}</div>
        <div className="text-[12px] text-slate-400 mt-1 max-w-sm">{t('aula.screenEmptySub')}</div>
      </div>
    )
  }

  return (
    <div className="w-full h-full rounded-xl bg-slate-950 overflow-hidden flex flex-col ring-2 ring-emerald-500/70">
      <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px]">
        <span className="font-bold text-emerald-300 flex items-center gap-1.5 truncate">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          {label}
        </span>
        {isLocal && onStop && (
          <button onClick={onStop} className="text-[10px] font-bold px-2 py-0.5 rounded bg-coral-600 text-white flex items-center gap-1">
            <MonitorOff className="w-3 h-3" /> {t('aula.stopSharePc')}
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 bg-black flex items-center justify-center">
        <video ref={ref} autoPlay playsInline muted={isLocal} className="w-full h-full object-contain" />
      </div>
    </div>
  )
}

export default function Aula() {
  const { t } = useTranslation()
  const { id } = useParams()
  const roomKey = id || 'demo'
  const { user } = useAuth()
  const meTeacher = ['admin', 'teacher'].includes(user?.role)

  const [data, setData] = useState(null)
  const [wsTicket, setWsTicket] = useState(null)
  const [iceServers, setIceServers] = useState([])
  const [accessError, setAccessError] = useState('')

  const [scene, setScene] = useState(2) // ORBITA · Build
  const [stageMode, setStageMode] = useState('board') // board | screen | split
  const [mobileView, setMobileView] = useState('board') // board | video | chat
  const [elapsed, setElapsed] = useState(0)
  const [participants, setParticipants] = useState(1)
  const [muted, setMuted] = useState(true)
  const [camOff, setCamOff] = useState(false)
  const [handUp, setHandUp] = useState(false)

  // Streams de ventana PC compartida (local o remota)
  const [localScreen, setLocalScreen] = useState(null)
  const [remoteScreen, setRemoteScreen] = useState(null)
  const activeScreen = localScreen || remoteScreen

  // Panel derecho: chat | notes | memory | activity
  const [tab, setTab] = useState('chat')
  const [sharedNotes, setSharedNotes] = useState('')
  const [privateNotes, setPrivateNotes] = useState('')
  const [notesSaved, setNotesSaved] = useState(false)
  const [savingNotes, setSavingNotes] = useState(false)
  const [memorySources, setMemorySources] = useState([])

  const [reactions, setReactions] = useState([])
  const [panelOpen, setPanelOpen] = useState(false)
  const [recording, setRecording] = useState(false)

  const reactId = useRef(0)
  const boardApi = useRef(null)
  const chatApi = useRef(null)
  const videoApi = useRef(null)
  const recRef = useRef(null)

  const onBoardReady = useCallback((h) => { boardApi.current = h }, [])
  const onChatReady = useCallback((h) => { chatApi.current = h }, [])
  const onVideoReady = useCallback((h) => { videoApi.current = h }, [])

  // Cargar datos del aula + emitir ws-ticket efímero (60 s)
  useEffect(() => {
    let cancelled = false
    setAccessError('')
    Promise.all([getAula(roomKey), getAulaWsTicket(roomKey)])
      .then(([aulaInfo, tk]) => {
        if (cancelled) return
        setData(aulaInfo)
        setWsTicket(tk.ticket)
        setIceServers(tk.ice_servers || aulaInfo.ice_servers || [])
        if (aulaInfo.student_id) {
          getStudyMemory(aulaInfo.student_id).then((m) => {
            if (!cancelled) setMemorySources(m.sources || [])
          }).catch(() => {})
        } else if (!meTeacher) {
          getStudyMemory().then((m) => {
            if (!cancelled) setMemorySources(m.sources || [])
          }).catch(() => {})
        }
      })
      .catch((e) => {
        if (!cancelled) setAccessError(e.message || 'Sin acceso al aula')
      })

    getSessionNotes(roomKey)
      .then((n) => {
        if (cancelled) return
        setSharedNotes(n.shared_notes || '')
        if (typeof n.teacher_private_notes === 'string') setPrivateNotes(n.teacher_private_notes)
      })
      .catch(() => {})

    return () => { cancelled = true }
  }, [roomKey, meTeacher])

  // Cronómetro
  useEffect(() => {
    const iv = setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => clearInterval(iv)
  }, [])

  // Al iniciar/detener pantalla compartida, cambiar automáticamente el modo de escenario
  useEffect(() => {
    if (activeScreen && stageMode === 'board') {
      setStageMode('split')
    } else if (!activeScreen && stageMode === 'screen') {
      setStageMode('board')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScreen])

  // Refrescar Excalidraw cuando vuelve a ser visible (revisión B-5: nunca usar display:none)
  useEffect(() => {
    const visibleDesktop = stageMode !== 'screen'
    const visibleMobile = mobileView === 'board'
    if (visibleDesktop || visibleMobile) {
      const tm = setTimeout(() => boardApi.current?.refresh?.(), 120)
      return () => clearTimeout(tm)
    }
  }, [stageMode, mobileView])

  const scenesRaw = t('aula.scenes', { returnObjects: true })
  const scenes = Array.isArray(scenesRaw) ? scenesRaw : []
  const goal = scenes[scene]?.goal || ''

  const insertCard = (card) => {
    boardApi.current?.insertFlashcard(card)
    chatApi.current?.logActivity('card', card.fr)
    if (card.audio) {
      try { new Audio(card.audio).play().catch(() => {}) } catch { /* ignore */ }
    }
    setPanelOpen(false)
  }

  const toggleHand = () => {
    setHandUp((v) => {
      if (!v) chatApi.current?.logActivity('hand')
      return !v
    })
  }

  // Captura nativa de la pizarra Excalidraw (reemplaza captureLargeVideoScreenshot de Jitsi)
  const captureBoard = () => {
    const dataURL = boardApi.current?.exportPng?.()
    if (!dataURL) return
    const a = document.createElement('a')
    a.href = dataURL
    a.download = `aula-${mmss(elapsed).replace(':', '')}.png`
    a.click()
  }

  const addFloat = useCallback((emoji) => {
    const rid = ++reactId.current
    setReactions((r) => [...r, { id: rid, emoji, x: 20 + Math.random() * 60 }])
    setTimeout(() => setReactions((r) => r.filter((x) => x.id !== rid)), 1600)
  }, [])

  const react = (emoji) => chatApi.current?.logActivity('reaction', emoji)

  const toggleRecord = async () => {
    if (recording) { recRef.current?.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      const type = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm'
      const rec = new MediaRecorder(stream, { mimeType: type })
      const chunks = []
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
      rec.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop())
        setRecording(false)
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob(chunks, { type }))
        a.download = `clase-${roomKey}-${new Date().toISOString().slice(0, 10)}.webm`
        a.click()
      }
      stream.getVideoTracks()[0].onended = () => { if (rec.state !== 'inactive') rec.stop() }
      recRef.current = rec
      rec.start()
      setRecording(true)
    } catch { setRecording(false) }
  }

  const persistNotes = async () => {
    setSavingNotes(true)
    try {
      const payload = { shared_notes: sharedNotes }
      if (meTeacher) payload.teacher_private_notes = privateNotes
      await saveSessionNotes(roomKey, payload)
      setNotesSaved(true)
      setTimeout(() => setNotesSaved(false), 2200)
    } catch { /* ignore */ } finally {
      setSavingNotes(false)
    }
  }

  if (accessError) {
    return (
      <div className="h-[100dvh] grid place-items-center bg-slate-50 p-6">
        <div className="max-w-md w-full rounded-2xl bg-white ring-1 ring-slate-200 p-6 text-center shadow-soft">
          <div className="text-lg font-extrabold text-slate-900">{t('aula.accessDenied')}</div>
          <p className="text-sm text-slate-500 mt-1">{accessError}</p>
          <Link to={meTeacher ? '/profe' : '/'} className="mt-4 inline-block px-5 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-bold">
            {t('common.back')}
          </Link>
        </div>
      </div>
    )
  }

  const showBoardDesktop = stageMode !== 'screen'
  const showScreenDesktop = stageMode === 'screen' || stageMode === 'split'
  const exitTo = meTeacher ? '/profe' : '/panel'

  return (
    <div className="h-[100dvh] flex flex-col bg-slate-100 text-slate-800 overflow-hidden">
      <style>{`@keyframes floatUp{0%{opacity:0;transform:translateY(10px) scale(.6)}15%{opacity:1}100%{opacity:0;transform:translateY(-120px) scale(1.3)}}`}</style>

      {/* ===== FILA SUPERIOR: logo SVG + header ===== */}
      <div className="flex shrink-0">
        <div className="hidden lg:flex w-52 shrink-0 bg-slate-900 text-white items-center gap-2.5 px-4 py-2">
          <svg width="26" height="28" viewBox="0 0 40 44" fill="none" className="shrink-0">
            <path d="M7 37 L20 7 L33 37" stroke="#818CF8" strokeWidth="4.8" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M13 27 H27" stroke="#818CF8" strokeWidth="4.8" strokeLinecap="round" />
            <circle cx="20" cy="7" r="3.4" fill="#fb7185" />
          </svg>
          <div className="leading-tight">
            <div className="font-black text-[15px] tracking-tight">Aula Francés</div>
            <div className="text-[10px] text-slate-400">{t('aula.brandSub')}</div>
          </div>
        </div>

        <header className="flex-1 bg-white border-b border-slate-200 flex items-center gap-2 lg:gap-4 px-3 lg:px-4 py-2 min-w-0">
          <div className="min-w-0 max-w-[200px] lg:max-w-xs">
            <div className="text-[13.5px] font-black text-slate-900 truncate">{data?.title || t('aula.unitTitle')}</div>
            <div className="text-[10.5px] text-slate-500 truncate hidden sm:block">
              <b className="font-semibold">{t('aula.objectiveLabel')}</b> {goal}
            </div>
          </div>

          {/* Selector de escenario central (escritorio): Pizarra | Ventana PC | Dividida 50/50 */}
          <div className="hidden lg:flex items-center bg-slate-100 p-0.5 rounded-xl gap-0.5 shrink-0">
            {[
              ['board', PenTool, t('aula.modeBoard')],
              ['split', Columns2, t('aula.modeSplit')],
              ['screen', MonitorUp, t('aula.modeScreen')],
            ].map(([m, Icon, label]) => (
              <button
                key={m}
                onClick={() => setStageMode(m)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                  stageMode === m ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
                {m !== 'board' && activeScreen && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
              </button>
            ))}
          </div>

          {/* ORBITA stepper compacto */}
          <div className="hidden xl:flex flex-1 items-center justify-center">
            <div className="flex items-center">
              {scenes.map((s, i) => (
                <div key={i} className="flex items-center">
                  <button onClick={() => setScene(i)} className="flex flex-col items-center gap-0.5 px-0.5">
                    <span className={`w-6 h-6 rounded-full grid place-items-center text-[10px] font-bold ring-1 transition-colors ${
                      i === scene ? 'bg-brand-600 text-white ring-brand-600' : i < scene ? 'bg-brand-50 text-brand-600 ring-brand-200' : 'bg-white text-slate-400 ring-slate-200'
                    }`}>{s.title.charAt(0)}</span>
                    <span className={`text-[8.5px] ${i === scene ? 'text-brand-700 font-semibold' : 'text-slate-400'}`}>{s.title}</span>
                  </button>
                  {i < scenes.length - 1 && <span className={`w-4 h-px mb-3 ${i < scene ? 'bg-brand-300' : 'bg-slate-200'}`} />}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <span className={`hidden md:flex items-center gap-1.5 pl-0.5 pr-2 py-0.5 rounded-full ring-1 ${meTeacher ? 'bg-coral-50 ring-coral-200' : 'bg-brand-50 ring-brand-100'}`}>
              <span className={`w-6 h-6 rounded-full text-white grid place-items-center text-[10px] font-black ${meTeacher ? 'bg-gradient-to-br from-coral-500 to-coral-700' : 'bg-gradient-to-br from-brand-500 to-brand-700'}`}>
                {user?.name?.charAt(0) || '?'}
              </span>
              <span className="leading-none text-left">
                <span className={`block text-[10px] font-bold ${meTeacher ? 'text-coral-700' : 'text-brand-700'}`}>{user?.name || '—'}</span>
                <span className={`text-[8px] font-bold ${meTeacher ? 'text-coral-500' : 'text-brand-500'}`}>{(meTeacher ? t('role.teacher') : t('role.student')).toUpperCase()}</span>
              </span>
            </span>
            <div className="hidden sm:block text-right leading-tight">
              <div className="text-[11.5px] font-mono text-slate-700 flex items-center gap-1 justify-end"><Clock className="w-3.5 h-3.5" />{mmss(elapsed)}</div>
              <div className="text-[8.5px] text-slate-400">{t('aula.classTime')}</div>
            </div>
            <span className="text-[11px] font-bold text-coral-600 flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-coral-500 animate-pulse" />{t('aula.live')}</span>
            <span className="hidden sm:flex text-[12px] items-center gap-1 text-slate-500"><Users className="w-3.5 h-3.5" />{participants}</span>
            <Link to={exitTo} className="text-[12px] font-bold px-3 py-1.5 rounded-lg bg-coral-500/10 text-coral-600 ring-1 ring-coral-200 flex items-center gap-1">
              <PhoneOff className="w-3.5 h-3.5" /><span className="hidden sm:inline">{t('aula.finish')}</span>
            </Link>
          </div>
        </header>
      </div>

      {/* ===== CUERPO PRINCIPAL ===== */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative">
        {/* SIDEBAR IZQUIERDO (solo escritorio, controles 100 % reales) */}
        <aside className="hidden lg:flex w-52 shrink-0 flex-col border-r border-slate-200 bg-white overflow-y-auto p-3 gap-1.5">
          <div className="text-[9.5px] font-bold text-slate-400 tracking-wider px-2 pt-1">{t('aula.navLive')}</div>
          <button onClick={() => setStageMode('board')} className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] ${stageMode === 'board' ? 'bg-brand-50 text-brand-700 font-semibold' : 'text-slate-600 hover:bg-slate-50'}`}>
            <PenTool className="w-4 h-4" /> {t('aula.modeBoard')}
          </button>
          <button onClick={() => setStageMode('split')} className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] ${stageMode === 'split' ? 'bg-brand-50 text-brand-700 font-semibold' : 'text-slate-600 hover:bg-slate-50'}`}>
            <Columns2 className="w-4 h-4" /> {t('aula.modeSplit')}
          </button>
          <button onClick={() => { setStageMode(activeScreen ? 'screen' : 'split'); if (!localScreen) videoApi.current?.startScreenShare?.() }} className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] ${stageMode === 'screen' ? 'bg-emerald-50 text-emerald-700 font-semibold' : 'text-slate-600 hover:bg-slate-50'}`}>
            <MonitorUp className="w-4 h-4" /> {t('aula.sharePc')}
          </button>
          <button onClick={() => setPanelOpen(true)} className="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-slate-600 hover:bg-slate-50">
            <SquareStack className="w-4 h-4" /> {t('aula.panelTitle')}
          </button>

          <div className="text-[9.5px] font-bold text-slate-400 tracking-wider px-2 pt-3">{t('aula.navStudy')}</div>
          <button onClick={() => setTab('notes')} className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] ${tab === 'notes' ? 'bg-brand-50 text-brand-700 font-semibold' : 'text-slate-600 hover:bg-slate-50'}`}>
            <StickyNote className="w-4 h-4" /> {t('aula.tabNotes')}
          </button>
          <button onClick={() => setTab('memory')} className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] ${tab === 'memory' ? 'bg-brand-50 text-brand-700 font-semibold' : 'text-slate-600 hover:bg-slate-50'}`}>
            <Brain className="w-4 h-4" /> {t('aula.tabMemory')}
          </button>
          <Link to={data?.student_id ? `/estudio?student=${data.student_id}` : '/estudio'} target="_blank" rel="noreferrer" className="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-brand-600 hover:bg-brand-50 font-semibold">
            <BookOpen className="w-4 h-4" /> {t('aula.openStudio')}
          </Link>

          <div className="mt-auto pt-3 border-t border-slate-100 text-[11px] text-slate-400 px-2 leading-snug">
            {t('aula.screenTip')}
          </div>
        </aside>

        {/* ESCENARIO CENTRAL: Pizarra + Ventana PC embebida (en móvil ocupa 100 % si mobileView === 'board') */}
        <section className={`flex-1 min-h-0 flex flex-col bg-white relative ${mobileView !== 'board' ? 'invisible pointer-events-none absolute inset-0 lg:visible lg:pointer-events-auto lg:static' : ''}`}>
          <div className="flex-1 min-h-0 relative flex gap-2 p-2">
            {/* Ventana del PC compartida (en modo screen o split) */}
            {showScreenDesktop && (
              <div className={`${stageMode === 'screen' ? 'w-full' : 'w-1/2'} h-full min-w-0`}>
                <ScreenStage
                  stream={activeScreen}
                  label={localScreen ? t('aula.sharingYourPc') : t('aula.viewingRemotePc')}
                  isLocal={!!localScreen}
                  onStop={() => videoApi.current?.stopScreenShare?.()}
                />
              </div>
            )}

            {/* Pizarra Excalidraw COMPARTIDA — nunca display:none (revisión B-5) */}
            <div className={`relative min-w-0 rounded-xl overflow-hidden ring-1 ring-slate-200 ${
              showBoardDesktop
                ? (stageMode === 'split' ? 'w-1/2 h-full' : 'w-full h-full')
                : 'invisible pointer-events-none absolute inset-2'
            }`}>
              <div className="hidden sm:block absolute top-2 left-2 z-10 text-[11px] bg-white/95 rounded-lg ring-1 ring-slate-200 px-2.5 py-1 shadow-sm max-w-[240px]">
                <b className="text-brand-600">{t('aula.objective')}</b> <span className="text-slate-600">{goal}</span>
              </div>
              {wsTicket ? (
                <Suspense fallback={<div className="w-full h-full grid place-items-center text-slate-400 text-sm">{t('common.loading')}</div>}>
                  <AulaBoard room={`aula-${roomKey}`} userName={user?.name} ticket={wsTicket} onReady={onBoardReady} />
                </Suspense>
              ) : (
                <div className="w-full h-full grid place-items-center text-slate-400 text-sm">{t('common.loading')}</div>
              )}
              <div className="absolute inset-0 pointer-events-none overflow-hidden">
                {reactions.map((r) => (
                  <span key={r.id} className="absolute bottom-16 text-3xl" style={{ left: r.x + '%', animation: 'floatUp 1.6s ease-out forwards' }}>{r.emoji}</span>
                ))}
              </div>
            </div>
          </div>

          {/* Tira de flashcards rápidas (8/8 con audio Kore real) */}
          <div className="shrink-0 border-t border-slate-200 px-3 py-1.5 bg-white">
            <div className="flex gap-1.5 items-center overflow-x-auto pb-0.5">
              <span className="text-[9.5px] font-bold text-slate-400 shrink-0 mr-1">{t('aula.vocabInUse')}</span>
              {FLASHCARDS.slice(0, 5).map((c) => (
                <button key={c.fr} onClick={() => insertCard(c)} title={c.es}
                  className="text-[11px] bg-slate-100 hover:bg-brand-50 rounded-full px-2.5 py-1 flex items-center gap-1 text-slate-700 shrink-0">
                  {c.fr} <Volume2 className="w-3 h-3 text-brand-500" />
                </button>
              ))}
              <button onClick={() => setPanelOpen(true)} className="text-[11px] bg-brand-600 text-white rounded-full px-2.5 py-1 font-bold shrink-0">+</button>
            </div>
          </div>
        </section>

        {/* COLUMNA DERECHA: Videollamada WebRTC + Chat/Notas/Memoria/Actividad */}
        <aside className={`w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-white flex flex-col min-h-0 ${
          mobileView === 'board' ? 'hidden lg:flex' : 'flex-1 flex lg:flex-none'
        }`}>
          {/* Vídeo WebRTC (en móvil visible en pestaña 'video' junto a la pantalla compartida si existe) */}
          <div className={mobileView === 'chat' ? 'hidden lg:block' : 'block'}>
            <AulaVideo
              roomId={roomKey}
              ticket={wsTicket}
              iceServers={iceServers}
              onReady={onVideoReady}
              onPeersChange={setParticipants}
              onLocalScreenChange={setLocalScreen}
              onRemoteScreenChange={setRemoteScreen}
              onMicChange={setMuted}
              onCamChange={setCamOff}
            />
            {/* En móvil, dentro de la pestaña Vídeo, mostrar también la pantalla compartida del profe */}
            {mobileView === 'video' && (
              <div className="lg:hidden px-2 pb-2 h-64">
                <ScreenStage
                  stream={activeScreen}
                  label={localScreen ? t('aula.sharingYourPc') : t('aula.viewingRemotePc')}
                  isLocal={!!localScreen}
                  onStop={() => videoApi.current?.stopScreenShare?.()}
                />
              </div>
            )}
          </div>

          {/* Pestañas laterales (Chat | Notas | Memoria | Actividad) */}
          <div className={`flex-col flex-1 min-h-0 border-t border-slate-100 ${mobileView === 'video' ? 'hidden lg:flex' : 'flex'}`}>
            <div className="grid grid-cols-4 text-[11px] font-semibold border-b border-slate-100">
              {[
                ['chat', t('aula.tabChat')],
                ['notes', t('aula.tabNotes')],
                ['memory', t('aula.tabMemory')],
                ['activity', t('aula.tabActivity')],
              ].map(([k, label]) => (
                <button key={k} onClick={() => setTab(k)} className={`py-2 text-center truncate px-1 ${tab === k ? 'text-brand-700 border-b-2 border-brand-600' : 'text-slate-400'}`}>
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 flex flex-col">
              {/* Notas persistentes separadas (compartidas vs privadas del profe · revisión B-3) */}
              <div className={`${tab === 'notes' ? 'flex' : 'hidden'} flex-col flex-1 min-h-0 p-2.5 gap-2 overflow-y-auto`}>
                <div className="flex flex-col flex-1 min-h-[110px]">
                  <div className="text-[10px] font-bold text-slate-500 mb-1 flex items-center justify-between">
                    <span>{t('aula.sharedNotesLabel')}</span>
                    <span className="text-[9.5px] text-emerald-600 font-semibold">{t('aula.feedsMemory')}</span>
                  </div>
                  <textarea
                    value={sharedNotes}
                    onChange={(e) => setSharedNotes(e.target.value)}
                    placeholder={meTeacher ? t('aula.sharedNotesPlaceholderTeacher') : t('aula.sharedNotesPlaceholderStudent')}
                    className="w-full flex-1 min-h-[90px] resize-none rounded-lg bg-slate-50 ring-1 ring-slate-200 p-2 text-[12px] outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>

                {meTeacher && (
                  <div className="flex flex-col">
                    <div className="text-[10px] font-bold text-coral-600 mb-1 flex items-center gap-1">
                      <Lock className="w-3 h-3" /> {t('aula.privateNotesLabel')}
                    </div>
                    <textarea
                      value={privateNotes}
                      onChange={(e) => setPrivateNotes(e.target.value)}
                      placeholder={t('aula.privateNotesPlaceholder')}
                      className="w-full h-24 resize-none rounded-lg bg-coral-50/40 ring-1 ring-coral-200 p-2 text-[12px] outline-none focus:ring-2 focus:ring-coral-400"
                    />
                  </div>
                )}

                <button
                  onClick={persistNotes}
                  disabled={savingNotes}
                  className="w-full py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {notesSaved ? <><Check className="w-3.5 h-3.5" /> {t('aula.notesSaved')}</> : <><Save className="w-3.5 h-3.5" /> {savingNotes ? t('panel.skills.saving') : t('aula.saveNotes')}</>}
                </button>
              </div>

              {/* Memoria de lo estudiado dentro del Aula */}
              <div className={`${tab === 'memory' ? 'flex' : 'hidden'} flex-col flex-1 min-h-0 p-2.5 overflow-y-auto gap-2`}>
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-bold text-slate-500">{t('aula.memoryHeading')}</span>
                  <Link to={data?.student_id ? `/estudio?student=${data.student_id}` : '/estudio'} target="_blank" rel="noreferrer" className="text-[10.5px] font-bold text-brand-600">
                    {t('aula.openStudioShort')} →
                  </Link>
                </div>
                {memorySources.length === 0 ? (
                  <div className="text-[12px] text-slate-400 text-center py-6">{t('aula.memoryEmpty')}</div>
                ) : (
                  memorySources.slice(0, 8).map((s) => (
                    <div key={s.id} className="rounded-lg bg-slate-50 ring-1 ring-slate-200/80 p-2">
                      <div className="text-[11.5px] font-bold text-slate-800 truncate">{s.title}</div>
                      <div className="text-[10.5px] text-slate-500 line-clamp-2 mt-0.5">{s.excerpt}</div>
                    </div>
                  ))
                )}
              </div>

              {/* Chat + Actividad Yjs */}
              <div className={`${tab === 'chat' || tab === 'activity' ? 'flex' : 'hidden'} flex-col flex-1 min-h-0`}>
                {wsTicket ? (
                  <Suspense fallback={<div className="p-3 text-slate-400 text-[12px]">{t('common.loading')}</div>}>
                    <AulaChat room={`aula-${roomKey}-chat`} userName={user?.name} ticket={wsTicket} activeTab={tab} onReady={onChatReady} onReaction={addFloat} />
                  </Suspense>
                ) : (
                  <div className="p-3 text-slate-400 text-[12px]">{t('common.loading')}</div>
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* ===== PESTAÑAS MÓVILES (< lg · 100 % alto útil · M-02) ===== */}
      <div className="lg:hidden grid grid-cols-3 bg-white border-t border-slate-200 text-[11px] font-bold shrink-0">
        {[
          ['board', PenTool, t('aula.modeBoard')],
          ['video', Video, activeScreen ? t('aula.mobileVideoScreen') : t('aula.mobileVideo')],
          ['chat', MessageSquare, t('aula.mobileChatNotes')],
        ].map(([k, Icon, label]) => (
          <button
            key={k}
            onClick={() => setMobileView(k)}
            className={`py-2 flex flex-col items-center gap-0.5 ${mobileView === k ? 'text-brand-700 bg-brand-50/70' : 'text-slate-500'}`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* ===== BARRA INFERIOR DE CONTROLES ===== */}
      <footer className="bg-white border-t border-slate-200 flex items-center justify-between gap-2 px-3 lg:px-5 py-2 shrink-0">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <button onClick={toggleRecord}
            className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg ring-1 ${recording ? 'ring-coral-300 bg-coral-50 text-coral-600' : 'ring-slate-200 text-slate-500 hover:bg-slate-50'}`}>
            <Circle className={`w-3 h-3 fill-coral-500 text-coral-500 ${recording ? 'animate-pulse' : ''}`} />{recording ? t('aula.stopRecord') : t('aula.record')}
          </button>
          <button onClick={captureBoard} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg ring-1 ring-slate-200 hover:bg-slate-50">
            <Camera className="w-3.5 h-3.5" /><span className="hidden md:inline">{t('aula.capture')}</span>
          </button>
          {videoApi.current?.canShareScreen !== false && (
            <button
              onClick={() => videoApi.current?.startScreenShare?.()}
              className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg ring-1 font-semibold ${
                localScreen ? 'ring-coral-300 bg-coral-50 text-coral-600' : 'ring-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              }`}
            >
              {localScreen ? <MonitorOff className="w-3.5 h-3.5" /> : <MonitorUp className="w-3.5 h-3.5" />}
              {localScreen ? t('aula.stopSharePc') : t('aula.sharePc')}
            </button>
          )}
        </div>

        <button onClick={() => videoApi.current?.toggleMic?.()} className={`flex items-center gap-2 px-5 lg:px-7 py-2 rounded-xl font-bold text-[13px] shadow-md transition-colors ${
          muted ? 'bg-brand-600 text-white' : 'bg-emerald-500 text-white'
        }`}>
          {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          {muted ? t('aula.speak') : t('aula.mute')}
        </button>

        <div className="flex items-center gap-1 lg:gap-2 text-[10px] text-slate-500">
          <button onClick={toggleHand} className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg ${handUp ? 'bg-amber-50 text-amber-600' : 'hover:bg-slate-50'}`}>
            <Hand className="w-4 h-4" /><span className="hidden sm:inline">{handUp ? t('aula.lowerHand') : t('aula.raiseHand')}</span>
          </button>
          <button onClick={() => react('👏')} className="flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg hover:bg-slate-50">
            <span className="text-lg leading-none">👏</span><span className="hidden sm:inline">{t('aula.applause')}</span>
          </button>
          <button onClick={() => react('😊')} className="flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg hover:bg-slate-50">
            <span className="text-lg leading-none">😊</span><span className="hidden sm:inline">{t('aula.reactions')}</span>
          </button>
          <button onClick={() => setTab('activity')} className="hidden lg:flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg hover:bg-slate-50">
            <Activity className="w-4 h-4" /><span>{t('aula.tabActivity')}</span>
          </button>
        </div>
      </footer>

      {/* Modal Flashcards -> inserta en pizarra compartida + audio Kore */}
      {panelOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 grid place-items-end sm:place-items-center p-0 sm:p-6" onClick={() => setPanelOpen(false)}>
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-1">
              <div className="font-extrabold text-lg flex items-center gap-2 text-slate-800"><SquareStack className="w-5 h-5 text-brand-600" />{t('aula.panelTitle')}</div>
              <button onClick={() => setPanelOpen(false)} className="text-slate-400"><X className="w-5 h-5" /></button>
            </div>
            <p className="text-[12px] text-slate-400 mb-3">{t('aula.panelHint')}</p>
            <div className="grid grid-cols-2 gap-2">
              {FLASHCARDS.map((c) => (
                <button key={c.fr} onClick={() => insertCard(c)}
                  className="text-left rounded-xl ring-1 ring-slate-200 hover:ring-brand-400 hover:bg-brand-50/40 p-3 flex items-start gap-2.5">
                  <span className="text-2xl leading-none">{c.emoji}</span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-slate-800 truncate">{c.fr}</div>
                    <div className="text-[11px] text-slate-400 truncate">{c.es}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
