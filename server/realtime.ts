import type { Server as HttpServer } from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from './db.ts';
import { startInteractiveExecution, type InteractiveRunSession } from './interactiveProcess.ts';
import { writeLog } from './logger.ts';

interface PeerInfo {
  clientId: string;
  name: string;
  color: string;
  line: number;
  selectionEndLine?: number;
  filePath: string;
  role: string;
}

interface RepoRoomState {
  repoId: string;
  // Per-file live buffers so peers editing different files never overwrite each other
  fileBuffers: Map<string, { code: string; language: string; version: number }>;
  peers: Map<WebSocket, PeerInfo>;
}

const PEER_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];

export function attachRealtimeCollaboration(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const rooms = new Map<string, RepoRoomState>();

  function getOrCreateRoom(repoId: string): RepoRoomState {
    const existing = rooms.get(repoId);
    if (existing) return existing;

    const room: RepoRoomState = {
      repoId,
      fileBuffers: new Map(),
      peers: new Map(),
    };
    rooms.set(repoId, room);
    return room;
  }

  function broadcastToRoom(
    room: RepoRoomState,
    payload: unknown,
    exclude?: WebSocket,
    onlyFilePath?: string
  ): void {
    const serialized = JSON.stringify(payload);
    for (const [client, info] of room.peers.entries()) {
      if (client === exclude || client.readyState !== WebSocket.OPEN) continue;
      if (onlyFilePath && info.filePath !== onlyFilePath) continue;
      client.send(serialized);
    }
  }

  function sendPresence(room: RepoRoomState): void {
    const participants = Array.from(room.peers.values());
    broadcastToRoom(room, {
      type: 'room:presence',
      roomId: room.repoId,
      participants,
    });
  }

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID().slice(0, 8);
    let currentRoom: RepoRoomState | null = null;
    let activeExec: InteractiveRunSession | null = null;

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          roomId?: string;
          repoId?: string;
          filePath?: string;
          entryPath?: string;
          name?: string;
          role?: string;
          code?: string;
          language?: string;
          data?: string;
          line?: number;
          selectionEndLine?: number;
        };

        if (msg.type === 'exec:start') {
          if (activeExec) {
            activeExec.kill();
            activeExec = null;
          }
          const runCode = typeof msg.code === 'string' ? msg.code.slice(0, 250_000) : '';
          const runLang = typeof msg.language === 'string' ? msg.language.slice(0, 32) : 'python';
          const entryPath = typeof msg.entryPath === 'string' ? msg.entryPath.slice(0, 180) : undefined;
          const repoId = typeof msg.repoId === 'string' ? msg.repoId.slice(0, 64) : undefined;

          const workspaceFiles = repoId
            ? (db
                .prepare("SELECT path, content FROM repo_files WHERE repo_id = ? AND type = 'file' LIMIT 60")
                .all(repoId) as Array<{ path: string; content: string }>)
            : [];

          const sendSafe = (payload: unknown) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify(payload));
            }
          };

          void startInteractiveExecution(
            {
              code: runCode,
              language: runLang,
              entryPath,
              workspaceFiles,
            },
            {
              onReady: (runtimeLabel) => sendSafe({ type: 'exec:ready', runtimeLabel }),
              onStdout: (chunk) => sendSafe({ type: 'exec:stdout', data: chunk }),
              onStderr: (chunk) => sendSafe({ type: 'exec:stderr', data: chunk }),
              onExit: (info) => {
                activeExec = null;
                sendSafe({ type: 'exec:exit', ...info });
              },
            }
          ).then((session) => {
            if (ws.readyState !== WebSocket.OPEN) {
              session.kill();
              return;
            }
            activeExec = session;
          });
          return;
        }

        if (msg.type === 'exec:stdin') {
          activeExec?.sendStdin(typeof msg.data === 'string' ? msg.data : '');
          return;
        }

        if (msg.type === 'exec:eof') {
          activeExec?.sendEof();
          return;
        }

        if (msg.type === 'exec:kill') {
          activeExec?.kill();
          activeExec = null;
          return;
        }

        if (msg.type === 'room:join') {
          const safeRoomId = String(msg.roomId || 'repo-py-core').slice(0, 64);
          const safeFilePath = String(msg.filePath || 'src/main.py').slice(0, 180);

          if (currentRoom && currentRoom.repoId !== safeRoomId) {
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
            filePath: safeFilePath,
          };

          room.peers.set(ws, peer);
          currentRoom = room;

          ws.send(
            JSON.stringify({
              type: 'room:init',
              roomId: room.repoId,
              filePath: safeFilePath,
              clientId,
              participants: Array.from(room.peers.values()),
            })
          );

          sendPresence(room);
          writeLog('info', 'realtime', 'Peer joined per-file collaboration room', {
            meta: { roomId: room.repoId, filePath: safeFilePath, clientId, peerCount: room.peers.size },
          });
          return;
        }

        if (!currentRoom) return;

        if (msg.type === 'file:focus' && typeof msg.filePath === 'string') {
          const peer = currentRoom.peers.get(ws);
          if (peer) {
            peer.filePath = msg.filePath.slice(0, 180);
            peer.line = 1;
            peer.selectionEndLine = undefined;
            sendPresence(currentRoom);
          }
          return;
        }

        if (msg.type === 'doc:update' && typeof msg.code === 'string') {
          if (msg.code.length > 250_000) return;
          const peer = currentRoom.peers.get(ws);
          const targetFile =
            typeof msg.filePath === 'string' && msg.filePath.trim()
              ? msg.filePath.slice(0, 180)
              : peer?.filePath || 'src/main.py';

          const prev = currentRoom.fileBuffers.get(targetFile);
          const nextVersion = (prev?.version ?? 0) + 1;
          currentRoom.fileBuffers.set(targetFile, {
            code: msg.code,
            language: prev?.language ?? 'python',
            version: nextVersion,
          });

          // Broadcast strictly to peers currently viewing the same file (zero cross-file clobbering!)
          broadcastToRoom(
            currentRoom,
            {
              type: 'doc:update',
              roomId: currentRoom.repoId,
              filePath: targetFile,
              code: msg.code,
              version: nextVersion,
              senderId: clientId,
            },
            ws,
            targetFile
          );
          return;
        }

        if (msg.type === 'lang:change' && typeof msg.language === 'string') {
          const peer = currentRoom.peers.get(ws);
          const targetFile =
            typeof msg.filePath === 'string' && msg.filePath.trim()
              ? msg.filePath.slice(0, 180)
              : peer?.filePath || 'src/main.py';
          const safeLang = msg.language.slice(0, 30);

          db.prepare('UPDATE repo_files SET language = ?, updated_at = ? WHERE repo_id = ? AND path = ?').run(
            safeLang,
            new Date().toISOString(),
            currentRoom.repoId,
            targetFile
          );
          broadcastToRoom(
            currentRoom,
            {
              type: 'lang:change',
              roomId: currentRoom.repoId,
              filePath: targetFile,
              language: safeLang,
              senderId: clientId,
            },
            ws,
            targetFile
          );
          return;
        }

        if (msg.type === 'cursor:move' && typeof msg.line === 'number') {
          const peer = currentRoom.peers.get(ws);
          if (peer) {
            peer.line = Math.max(1, Math.min(50000, Math.floor(msg.line)));
            peer.selectionEndLine =
              typeof msg.selectionEndLine === 'number'
                ? Math.max(1, Math.min(50000, Math.floor(msg.selectionEndLine)))
                : undefined;
            if (typeof msg.filePath === 'string' && msg.filePath.trim()) {
              peer.filePath = msg.filePath.slice(0, 180);
            }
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
      if (activeExec) {
        activeExec.kill();
        activeExec = null;
      }
      if (currentRoom) {
        currentRoom.peers.delete(ws);
        sendPresence(currentRoom);
      }
    });
  });

  return wss;
}
