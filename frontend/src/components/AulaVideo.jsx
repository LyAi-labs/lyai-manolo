import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Video, VideoOff, MonitorUp, MonitorOff, Wifi, AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * Videollamada WebRTC 1-a-1 nativa + canal independiente de Ventana/Pantalla compartida.
 * - Señalización en wss://<host>/collab/rtc/<roomId> con autenticación en el 1.er mensaje JSON (sin token en URL).
 * - Perfect Negotiation (alumno polite / profesor impolite) para cámara+micro (camPc).
 * - Segundo RTCPeerConnection dedicado (screenPc) solo para pantalla compartida -> cero ambigüedad en ontrack y cero glare.
 */
export default function AulaVideo({
  roomId,
  ticket,
  iceServers,
  onReady,
  onPeersChange,
  onLocalScreenChange,
  onRemoteScreenChange,
  onMicChange,
  onCamChange,
  onRemoteNameChange,
}) {
  const { t } = useTranslation()
  const localVideoRef = useRef(null)
  const remoteVideoRef = useRef(null)

  const wsRef = useRef(null)
  const camPcRef = useRef(null)
  const screenPcRef = useRef(null)
  const localStreamRef = useRef(null)
  const localScreenRef = useRef(null)
  const politeRef = useRef(true)
  const makingOfferRef = useRef(false)
  const ignoreOfferRef = useRef(false)
  const remotePeerIdRef = useRef(null)
  const iceSlowTimerRef = useRef(null)

  const [connState, setConnState] = useState('connecting') // connecting | waiting | connected | slow | error
  const [remoteName, setRemoteName] = useState('')
  useEffect(() => { onRemoteNameChange?.(remoteName) }, [remoteName])
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false)
  const [muted, setMuted] = useState(true)
  const [camOff, setCamOff] = useState(false)
  const [sharingScreen, setSharingScreen] = useState(false)
  const [mediaErr, setMediaErr] = useState('')

  const canShareScreen =
    typeof navigator !== 'undefined' &&
    !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia)

  const sendSig = (obj) => {
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj))
    }
  }

  useEffect(() => {
    if (!roomId || !ticket) return undefined
    let closed = false

    const servers = Array.isArray(iceServers) && iceServers.length
      ? iceServers
      : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]

    const clearSlowTimer = () => {
      if (iceSlowTimerRef.current) {
        clearTimeout(iceSlowTimerRef.current)
        iceSlowTimerRef.current = null
      }
    }

    const startSlowTimer = () => {
      clearSlowTimer()
      iceSlowTimerRef.current = setTimeout(() => {
        if (!closed && camPcRef.current && camPcRef.current.iceConnectionState !== 'connected' && camPcRef.current.iceConnectionState !== 'completed') {
          setConnState('slow')
        }
      }, 9000)
    }

    function createCamPc() {
      if (camPcRef.current) {
        try { camPcRef.current.close() } catch { /* ignore */ }
      }
      const pc = new RTCPeerConnection({ iceServers: servers })
      camPcRef.current = pc

      const localStream = localStreamRef.current
      if (localStream && localStream.getTracks().length > 0) {
        localStream.getTracks().forEach((tr) => pc.addTrack(tr, localStream))
      } else {
        // Permite recibir vídeo y audio del otro participante aunque este dispositivo no tenga webcam/micro.
        pc.addTransceiver('video', { direction: 'recvonly' })
        pc.addTransceiver('audio', { direction: 'recvonly' })
      }

      pc.onicecandidate = ({ candidate }) => {
        if (candidate) sendSig({ type: 'ice', candidate, to: remotePeerIdRef.current || undefined })
      }

      pc.ontrack = (ev) => {
        const stream = ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track])
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream
        }
        if (ev.track.kind === 'video') setHasRemoteVideo(true)
      }

      pc.onnegotiationneeded = async () => {
        if (!remotePeerIdRef.current) return
        try {
          makingOfferRef.current = true
          await pc.setLocalDescription()
          sendSig({ type: 'offer', description: pc.localDescription, to: remotePeerIdRef.current })
        } catch {
          // ignore glare
        } finally {
          makingOfferRef.current = false
        }
      }

      pc.oniceconnectionstatechange = () => {
        const st = pc.iceConnectionState
        if (st === 'connected' || st === 'completed') {
          clearSlowTimer()
          setConnState('connected')
        } else if (st === 'checking') {
          startSlowTimer()
        } else if (st === 'failed' || st === 'disconnected') {
          setConnState('slow')
        }
      }

      return pc
    }

    function createScreenPc() {
      if (screenPcRef.current) {
        try { screenPcRef.current.close() } catch { /* ignore */ }
      }
      const spc = new RTCPeerConnection({ iceServers: servers })
      screenPcRef.current = spc

      spc.onicecandidate = ({ candidate }) => {
        if (candidate) sendSig({ type: 'screen-ice', candidate, to: remotePeerIdRef.current || undefined })
      }

      spc.ontrack = (ev) => {
        const stream = ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track])
        onRemoteScreenChange?.(stream)
        ev.track.onended = () => onRemoteScreenChange?.(null)
      }

      return spc
    }

    async function sendScreenOfferToPeer(peerId) {
      const scr = localScreenRef.current
      if (!scr || !peerId) return
      const spc = createScreenPc()
      scr.getTracks().forEach((tr) => spc.addTrack(tr, scr))
      const offer = await spc.createOffer()
      await spc.setLocalDescription(offer)
      sendSig({ type: 'screen-offer', description: spc.localDescription, to: peerId })
    }

    async function initMediaAndSocket() {
      // 1) Pedir cámara/micro (degrada limpiamente si el navegador no concede permisos)
      try {
        if (navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
          if (closed) {
            stream.getTracks().forEach((tr) => tr.stop())
            return
          }
          // Arrancar silenciado por defecto (mismo comportamiento que antes)
          stream.getAudioTracks().forEach((tr) => { tr.enabled = false })
          localStreamRef.current = stream
          if (localVideoRef.current) localVideoRef.current.srcObject = stream
          setMuted(true)
          setCamOff(false)
          onMicChange?.(true)
          onCamChange?.(false)
        }
      } catch {
        setMediaErr(t('aula.rtcNoCam'))
        setCamOff(true)
        onCamChange?.(true)
      }

      if (closed) return

      // 2) Abrir WebSocket de señalización (sin token en URL; auth en el primer mensaje JSON)
      const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/collab/rtc/' + encodeURIComponent(roomId)
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token: ticket }))
      }

      ws.onmessage = async (ev) => {
        let msg
        try { msg = JSON.parse(ev.data) } catch { return }

        if (msg.type === 'joined') {
          politeRef.current = !!msg.polite
          const peers = msg.peers || []
          onPeersChange?.(peers.length + 1)
          if (peers.length > 0) {
            const target = peers[0]
            remotePeerIdRef.current = target.peerId
            setRemoteName(target.name || '')
            const pc = createCamPc()
            // El participante impolite (o el que ya tiene par) inicia oferta; Perfect Negotiation resuelve cualquier cruce.
            try {
              makingOfferRef.current = true
              await pc.setLocalDescription()
              sendSig({ type: 'offer', description: pc.localDescription, to: target.peerId })
            } catch { /* ignore */ } finally {
              makingOfferRef.current = false
            }
            if (localScreenRef.current) {
              sendScreenOfferToPeer(target.peerId).catch(() => {})
            }
          } else {
            setConnState('waiting')
          }
          return
        }

        if (msg.type === 'peer-joined') {
          const peer = msg.peer
          remotePeerIdRef.current = peer.peerId
          setRemoteName(peer.name || '')
          onPeersChange?.(2)
          createCamPc()
          if (localScreenRef.current) {
            sendScreenOfferToPeer(peer.peerId).catch(() => {})
          }
          return
        }

        if (msg.type === 'peer-left') {
          if (msg.peerId === remotePeerIdRef.current) {
            remotePeerIdRef.current = null
            setRemoteName('')
            setHasRemoteVideo(false)
            setConnState('waiting')
            onPeersChange?.(1)
            onRemoteScreenChange?.(null)
            if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null
            if (camPcRef.current) { try { camPcRef.current.close() } catch { /* */ } camPcRef.current = null }
            if (screenPcRef.current) { try { screenPcRef.current.close() } catch { /* */ } screenPcRef.current = null }
          }
          return
        }

        // --- Señalización cámara+micro (Perfect Negotiation) ---
        if (msg.type === 'offer' || msg.type === 'answer') {
          if (msg.from) remotePeerIdRef.current = msg.from
          if (msg.fromName) setRemoteName(msg.fromName)
          const pc = camPcRef.current || createCamPc()
          const desc = msg.description
          const offerCollision = desc.type === 'offer' && (makingOfferRef.current || pc.signalingState !== 'stable')
          ignoreOfferRef.current = !politeRef.current && offerCollision
          if (ignoreOfferRef.current) return
          try {
            await pc.setRemoteDescription(desc)
            if (desc.type === 'offer') {
              await pc.setLocalDescription()
              sendSig({ type: 'answer', description: pc.localDescription, to: msg.from })
            }
          } catch { /* ignore */ }
          return
        }

        if (msg.type === 'ice') {
          const pc = camPcRef.current
          if (pc && msg.candidate && !ignoreOfferRef.current) {
            try { await pc.addIceCandidate(msg.candidate) } catch { /* ignore */ }
          }
          return
        }

        // --- Señalización dedicada de Ventana/Pantalla compartida (screenPc) ---
        if (msg.type === 'screen-offer') {
          const spc = createScreenPc()
          try {
            await spc.setRemoteDescription(msg.description)
            const answer = await spc.createAnswer()
            await spc.setLocalDescription(answer)
            sendSig({ type: 'screen-answer', description: spc.localDescription, to: msg.from })
          } catch { /* ignore */ }
          return
        }

        if (msg.type === 'screen-answer') {
          const spc = screenPcRef.current
          if (spc) {
            try { await spc.setRemoteDescription(msg.description) } catch { /* ignore */ }
          }
          return
        }

        if (msg.type === 'screen-ice') {
          const spc = screenPcRef.current
          if (spc && msg.candidate) {
            try { await spc.addIceCandidate(msg.candidate) } catch { /* ignore */ }
          }
          return
        }

        if (msg.type === 'screen-stop') {
          onRemoteScreenChange?.(null)
          if (screenPcRef.current) {
            try { screenPcRef.current.close() } catch { /* ignore */ }
            screenPcRef.current = null
          }
        }
      }

      ws.onclose = (ev) => {
        if (!closed && (ev.code === 4001 || ev.code === 4003)) {
          setConnState('error')
        }
      }
    }

    initMediaAndSocket()

    return () => {
      closed = true
      clearSlowTimer()
      try { wsRef.current?.close() } catch { /* ignore */ }
      try { camPcRef.current?.close() } catch { /* ignore */ }
      try { screenPcRef.current?.close() } catch { /* ignore */ }
      localStreamRef.current?.getTracks().forEach((tr) => tr.stop())
      localScreenRef.current?.getTracks().forEach((tr) => tr.stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, ticket])

  const toggleMic = () => {
    const stream = localStreamRef.current
    if (!stream) return
    const nextMuted = !muted
    stream.getAudioTracks().forEach((tr) => { tr.enabled = !nextMuted })
    setMuted(nextMuted)
    onMicChange?.(nextMuted)
  }

  const toggleCam = () => {
    const stream = localStreamRef.current
    if (!stream) return
    const nextOff = !camOff
    stream.getVideoTracks().forEach((tr) => { tr.enabled = !nextOff })
    setCamOff(nextOff)
    onCamChange?.(nextOff)
  }

  const stopScreenShare = () => {
    const scr = localScreenRef.current
    if (scr) {
      scr.getTracks().forEach((tr) => tr.stop())
      localScreenRef.current = null
    }
    if (screenPcRef.current) {
      try { screenPcRef.current.close() } catch { /* ignore */ }
      screenPcRef.current = null
    }
    sendSig({ type: 'screen-stop', to: remotePeerIdRef.current || undefined })
    setSharingScreen(false)
    onLocalScreenChange?.(null)
  }

  const startScreenShare = async () => {
    if (!canShareScreen) return
    if (sharingScreen) {
      stopScreenShare()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: 'always', frameRate: { ideal: 24, max: 30 } },
        audio: true,
      })
      localScreenRef.current = stream
      setSharingScreen(true)
      onLocalScreenChange?.(stream)

      const vTrack = stream.getVideoTracks()[0]
      if (vTrack) {
        vTrack.onended = () => stopScreenShare()
      }

      if (remotePeerIdRef.current) {
        const servers = Array.isArray(iceServers) && iceServers.length
          ? iceServers
          : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]
        if (screenPcRef.current) {
          try { screenPcRef.current.close() } catch { /* ignore */ }
        }
        const spc = new RTCPeerConnection({ iceServers: servers })
        screenPcRef.current = spc
        spc.onicecandidate = ({ candidate }) => {
          if (candidate) sendSig({ type: 'screen-ice', candidate, to: remotePeerIdRef.current || undefined })
        }
        stream.getTracks().forEach((tr) => spc.addTrack(tr, stream))
        const offer = await spc.createOffer()
        await spc.setLocalDescription(offer)
        sendSig({ type: 'screen-offer', description: spc.localDescription, to: remotePeerIdRef.current })
      }
    } catch {
      // Usuario canceló selector de ventana
    }
  }

  useEffect(() => {
    onReady?.({ toggleMic, toggleCam, startScreenShare, stopScreenShare, canShareScreen, sharingScreen })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [muted, camOff, sharingScreen])

  const statusBadge = {
    connecting: { text: t('aula.rtcConnecting'), cls: 'bg-amber-500/20 text-amber-200' },
    waiting: { text: t('aula.rtcWaiting'), cls: 'bg-slate-500/30 text-slate-200' },
    connected: { text: t('aula.rtcConnected'), cls: 'bg-emerald-500/25 text-emerald-200' },
    slow: { text: t('aula.rtcSlow'), cls: 'bg-amber-500/30 text-amber-200' },
    error: { text: t('aula.rtcError'), cls: 'bg-coral-500/30 text-coral-200' },
  }[connState] || { text: '', cls: '' }

  return (
    <div className="shrink-0 p-2">
      <div className="flex items-center justify-between mb-1">
        <div className="text-[10px] font-bold text-slate-500 flex items-center gap-1.5 truncate">
          <Wifi className={`w-3 h-3 ${connState === 'connected' ? 'text-emerald-500' : 'text-slate-400'}`} />
          <span>{remoteName || `${t('aula.prof')} · ${t('aula.student')}`}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={toggleMic}
            title={muted ? t('aula.speak') : t('aula.mute')}
            className={`w-6 h-6 rounded-full grid place-items-center ${muted ? 'bg-slate-200 text-slate-500' : 'bg-emerald-100 text-emerald-700'}`}
          >
            {muted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
          </button>
          <button
            onClick={toggleCam}
            title="Cam"
            className={`w-6 h-6 rounded-full grid place-items-center ${camOff ? 'bg-slate-200 text-slate-500' : 'bg-emerald-100 text-emerald-700'}`}
          >
            {camOff ? <VideoOff className="w-3 h-3" /> : <Video className="w-3 h-3" />}
          </button>
          {canShareScreen && (
            <button
              onClick={startScreenShare}
              title={sharingScreen ? t('aula.stopSharePc') : t('aula.sharePc')}
              className={`h-6 px-2 rounded-full text-[10px] font-bold flex items-center gap-1 ${
                sharingScreen ? 'bg-coral-600 text-white' : 'bg-brand-600 text-white hover:bg-brand-700'
              }`}
            >
              {sharingScreen ? <MonitorOff className="w-3 h-3" /> : <MonitorUp className="w-3 h-3" />}
              <span className="hidden sm:inline">{sharingScreen ? t('aula.stopShort') : t('aula.pcShort')}</span>
            </button>
          )}
        </div>
      </div>

      <div className="relative h-44 lg:h-52 rounded-xl overflow-hidden bg-slate-900">
        {/* Vídeo remoto */}
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`w-full h-full object-cover ${hasRemoteVideo ? 'opacity-100' : 'opacity-0'}`}
        />
        {!hasRemoteVideo && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
            <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${statusBadge.cls}`}>
              {statusBadge.text}
            </span>
            {connState === 'slow' && (
              <div className="mt-2 text-[10px] text-amber-200 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                {t('aula.rtcNatHint')}
              </div>
            )}
            {mediaErr && <div className="mt-1.5 text-[10px] text-slate-400">{mediaErr}</div>}
          </div>
        )}

        {/* PiP local */}
        <div className="absolute right-2 bottom-2 w-24 h-16 rounded-lg overflow-hidden bg-slate-800 ring-2 ring-white/80 shadow-lg">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`w-full h-full object-cover scale-x-[-1] ${camOff ? 'opacity-0' : 'opacity-100'}`}
          />
          {camOff && (
            <div className="absolute inset-0 grid place-items-center text-[9px] font-bold text-slate-400">
              {t('aula.camOffLabel')}
            </div>
          )}
        </div>

        {/* Estado conexión arriba izq cuando ya hay vídeo */}
        {hasRemoteVideo && (
          <span className={`absolute top-2 left-2 text-[9px] font-bold px-2 py-0.5 rounded-full backdrop-blur ${statusBadge.cls}`}>
            ● {statusBadge.text}
          </span>
        )}
      </div>
    </div>
  )
}
