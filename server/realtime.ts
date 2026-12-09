import type { Server as HttpServer } from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from './db';
import { writeLog } from './logger';

interface PeerInfo {
  clientId: string;
  name: string;
  color: string;
  line: number;
  role: string;
}

interface RoomState {
  roomId: string;
  code: string;
  language: string;
  version: number;
  peers: Map<WebSocket, PeerInfo>;
}

const PEER_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];

export function attachRealtimeCollaboration(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const rooms = new Map<string, RoomState>();

  function getOrCreateRoom(roomId: string): RoomState {
    const existing = rooms.get(roomId);
    if (existing) return existing;

    const dbRepo = db
      .prepare('SELECT code_content, language FROM repositories WHERE id = ? OR slug = ?')
      .get(roomId, roomId) as { code_content: string; language: string } | undefined;

    const room: RoomState = {
      roomId,
      code:
        dbRepo?.code_content ??
        `# Welcome to LiCode — Real-Time Room (${roomId})\ndef greet(name):\n    print(f"Hello, {name}!")\n\ngreet("World")`,
      language: dbRepo?.language ?? 'python',
      version: 1,
      peers: new Map(),
    };
    rooms.set(roomId, room);
    return room;
  }

  function broadcastToRoom(room: RoomState, payload: unknown, exclude?: WebSocket): void {
    const serialized = JSON.stringify(payload);
    for (const client of room.peers.keys()) {
      if (client !== exclude && client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }

  function sendPresence(room: RoomState): void {
    const participants = Array.from(room.peers.values());
    broadcastToRoom(room, {
      type: 'room:presence',
      roomId: room.roomId,
      participants,
    });
  }

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID().slice(0, 8);
    let currentRoom: RoomState | null = null;

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          roomId?: string;
          name?: string;
          role?: string;
          code?: string;
          language?: string;
          line?: number;
        };

        if (msg.type === 'room:join') {
          const safeRoomId = String(msg.roomId || 'repo-py-core').slice(0, 64);

          if (currentRoom && currentRoom.roomId !== safeRoomId) {
            currentRoom.peers.delete(ws);
            sendPresence(currentRoom);
          }

          const room = getOrCreateRoom(safeRoomId);
          const color = PEER_COLORS[room.peers.size % PEER_COLORS.length];
          const peer: PeerInfo = {
            clientId,
            name: String(msg.name || `Dev-${clientId.slice(0, 4)}`).slice(0, 40),
            role: String(msg.role || 'developer').slice(0, 20),
            color,
            line: 1,
          };

          room.peers.set(ws, peer);
          currentRoom = room;

          ws.send(
            JSON.stringify({
              type: 'room:init',
              roomId: room.roomId,
              clientId,
              code: room.code,
              language: room.language,
              version: room.version,
              participants: Array.from(room.peers.values()),
            })
          );

          sendPresence(room);
          writeLog('info', 'realtime', 'Peer joined collaboration room', {
            meta: { roomId: room.roomId, clientId, peerCount: room.peers.size },
          });
          return;
        }

        if (!currentRoom) return;

        if (msg.type === 'doc:update' && typeof msg.code === 'string') {
          if (msg.code.length > 200_000) return;
          currentRoom.code = msg.code;
          currentRoom.version += 1;

          // Persist live edits back to SQLite if this room corresponds to a stored repository
          db.prepare('UPDATE repositories SET code_content = ?, updated_at = ? WHERE id = ?').run(
            msg.code,
            new Date().toISOString(),
            currentRoom.roomId
          );

          broadcastToRoom(
            currentRoom,
            {
              type: 'doc:update',
              roomId: currentRoom.roomId,
              code: currentRoom.code,
              version: currentRoom.version,
              senderId: clientId,
            },
            ws
          );
          return;
        }

        if (msg.type === 'lang:change' && typeof msg.language === 'string') {
          currentRoom.language = msg.language.slice(0, 30);
          db.prepare('UPDATE repositories SET language = ?, updated_at = ? WHERE id = ?').run(
            currentRoom.language,
            new Date().toISOString(),
            currentRoom.roomId
          );
          broadcastToRoom(
            currentRoom,
            {
              type: 'lang:change',
              roomId: currentRoom.roomId,
              language: currentRoom.language,
              senderId: clientId,
            },
            ws
          );
          return;
        }

        if (msg.type === 'cursor:move' && typeof msg.line === 'number') {
          const peer = currentRoom.peers.get(ws);
          if (peer) {
            peer.line = Math.max(1, Math.min(10000, Math.floor(msg.line)));
            sendPresence(currentRoom);
          }
        }
      } catch (err) {
        writeLog('warn', 'realtime', 'Malformed WebSocket message ignored', {
          meta: { error: err instanceof Error ? err.message : String(err) },
        });
      }
    });

    ws.on('close', () => {
      if (currentRoom) {
        currentRoom.peers.delete(ws);
        sendPresence(currentRoom);
        writeLog('info', 'realtime', 'Peer disconnected from room', {
          meta: { roomId: currentRoom.roomId, clientId, peerCount: currentRoom.peers.size },
        });
      }
    });
  });

  return wss;
}
