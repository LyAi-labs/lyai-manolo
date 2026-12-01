// Servidor de colaboración para Aula Francés (manolo-yjs):
// 1) Yjs (Excalidraw + Chat) en /collab/aula-<id> y /collab/aula-<id>-chat (autenticado con ws-ticket efímero 60s)
// 2) Señalización WebRTC 1-a-1 (cámara + pantalla compartida PC) en /collab/rtc/<id> (auth en 1.er mensaje JSON, sin token en URL)
const http = require('http')
const crypto = require('crypto')
const { WebSocketServer } = require('ws')
const { setupWSConnection } = require('y-websocket/bin/utils')

const PORT = process.env.PORT || 1234
const JWT_SECRET = process.env.JWT_SECRET || ''

function b64urlToBuf(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4)
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64')
}

function verifyTicket(token) {
  if (!token || !JWT_SECRET) return null
  const parts = String(token).split('.')
  if (parts.length !== 3) return null
  const [h, p, s] = parts
  try {
    const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${p}`).digest()
    const got = b64urlToBuf(s)
    if (expected.length !== got.length || !crypto.timingSafeEqual(expected, got)) return null
    const payload = JSON.parse(b64urlToBuf(p).toString('utf8'))
    if (payload.kind !== 'ws_ticket') return null
    if (typeof payload.exp === 'number' && Math.floor(Date.now() / 1000) > payload.exp) return null
    return payload
  } catch {
    return null
  }
}

// Salas WebRTC: roomId -> Set<{ ws, peerId, sub, name, role }>
const rtcRooms = new Map()

function sendJson(ws, obj) {
  if (ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)) } catch { /* ignore */ }
  }
}

function handleRtcConnection(ws, roomId) {
  let member = null
  const authTimer = setTimeout(() => {
    if (!member) ws.close(4001, 'auth_timeout')
  }, 10000)

  ws.on('message', (raw) => {
    let msg
    try { msg = JSON.parse(raw.toString('utf8')) } catch { return }

    if (!member) {
      if (msg.type !== 'auth') {
        ws.close(4001, 'auth_required')
        return
      }
      const payload = verifyTicket(msg.token)
      if (!payload || String(payload.room) !== String(roomId)) {
        ws.close(4001, 'invalid_ticket')
        return
      }
      clearTimeout(authTimer)
      const peerId = crypto.randomBytes(6).toString('hex')
      member = {
        ws,
        peerId,
        sub: String(payload.sub),
        name: String(payload.name || ''),
        role: String(payload.role || 'student'),
      }
      if (!rtcRooms.has(roomId)) rtcRooms.set(roomId, new Set())
      const room = rtcRooms.get(roomId)

      // Informar al nuevo participante de quienes ya están conectados
      const existing = []
      for (const other of room) {
        existing.push({ peerId: other.peerId, sub: other.sub, name: other.name, role: other.role })
        sendJson(other.ws, {
          type: 'peer-joined',
          peer: { peerId: member.peerId, sub: member.sub, name: member.name, role: member.role },
        })
      }
      room.add(member)
      const isTeacher = member.role === 'admin' || member.role === 'teacher'
      sendJson(ws, {
        type: 'joined',
        peerId: member.peerId,
        polite: !isTeacher,
        peers: existing,
      })
      return
    }

    if (msg.type === 'ping') {
      sendJson(ws, { type: 'pong' })
      return
    }

    // Reenviar señalización (offer/answer/ice + canal separado screen-offer/answer/ice/stop + media-state)
    const allowed = new Set([
      'offer', 'answer', 'ice',
      'screen-offer', 'screen-answer', 'screen-ice', 'screen-stop',
      'media-state',
    ])
    if (!allowed.has(msg.type)) return

    const room = rtcRooms.get(roomId)
    if (!room) return
    const outbound = {
      ...msg,
      from: member.peerId,
      fromName: member.name,
      fromRole: member.role,
    }
    for (const other of room) {
      if (other.ws !== ws && (!msg.to || msg.to === other.peerId)) {
        sendJson(other.ws, outbound)
      }
    }
  })

  ws.on('close', () => {
    clearTimeout(authTimer)
    if (!member) return
    const room = rtcRooms.get(roomId)
    if (!room) return
    room.delete(member)
    for (const other of room) {
      sendJson(other.ws, { type: 'peer-left', peerId: member.peerId, sub: member.sub })
    }
    if (room.size === 0) rtcRooms.delete(roomId)
  })
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' })
  res.end('manolo-yjs ok')
})

const wss = new WebSocketServer({ server })

wss.on('connection', (conn, req) => {
  const parsed = new URL(req.url || '/', 'http://localhost')
  // Traefik enruta PathPrefix(/collab) SIN StripPrefix -> pathname empieza por /collab/
  const cleanPath = parsed.pathname.replace(/^\/collab/, '') || '/'

  // 1) Señalización WebRTC: /collab/rtc/<roomId> (auth por primer mensaje JSON)
  if (cleanPath.startsWith('/rtc/')) {
    const roomId = decodeURIComponent(cleanPath.slice('/rtc/'.length)).replace(/\/+$/, '')
    if (!roomId) {
      conn.close(4003, 'missing_room')
      return
    }
    handleRtcConnection(conn, roomId)
    return
  }

  // 2) Salas Yjs: /collab/aula-<roomId> o /collab/aula-<roomId>-chat (auth por ws-ticket efímero 60s)
  const docName = decodeURIComponent(cleanPath.replace(/^\/+/, ''))
  const ticket = parsed.searchParams.get('ticket') || ''
  const payload = verifyTicket(ticket)
  if (!payload) {
    conn.close(4001, 'invalid_ticket')
    return
  }
  const expectedBase = `aula-${payload.room}`
  if (docName !== expectedBase && docName !== `${expectedBase}-chat`) {
    conn.close(4003, 'room_mismatch')
    return
  }
  // Limpiar query string antes de entregar a y-websocket para evitar contaminar el nombre de sala
  req.url = '/' + docName
  setupWSConnection(conn, req, { gc: true })
})

server.listen(PORT, '0.0.0.0', () => console.log(`[manolo-yjs] y-websocket + WebRTC signaling en :${PORT}`))
