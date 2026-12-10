import { createReadStream, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { addPlayer, applyAction, createRoom, playBotTurn, resolveBotDiscards } from './game.js';

const port = Number(process.env.PORT ?? 3001);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distPath = path.join(root, 'dist');
const rooms = new Map();
const playerSockets = new Map();
const sockets = new Set();
const botTimers = new Map();
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

function respond(response, status, body, contentType = 'text/plain; charset=utf-8') {
  response.writeHead(status, { 'content-type': contentType });
  response.end(body);
}

function serveApp(request, response) {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
  if (url.pathname === '/health') {
    respond(response, 200, 'ok');
    return;
  }

  if (request.method !== 'GET' || !existsSync(distPath)) {
    respond(response, 404, 'Build the app with npm run build before serving it here.');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    respond(response, 400, 'Invalid URL path.');
    return;
  }

  const requestedPath = path.resolve(distPath, `.${pathname}`);
  if (requestedPath !== distPath && !requestedPath.startsWith(`${distPath}${path.sep}`)) {
    respond(response, 403, 'Forbidden.');
    return;
  }

  const filePath = existsSync(requestedPath) && !pathname.endsWith('/')
    ? requestedPath
    : path.join(distPath, 'index.html');

  if (!existsSync(filePath)) {
    respond(response, 404, 'App not built yet.');
    return;
  }

  const extension = path.extname(filePath);
  response.writeHead(200, {
    'content-type': contentTypes[extension] ?? 'application/octet-stream',
    'x-content-type-options': 'nosniff',
  });
  createReadStream(filePath).pipe(response);
}

const server = createServer(serveApp);
const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 8192 });

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
  if (url.pathname !== '/socket') {
    socket.destroy();
    return;
  }

  webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
    webSocketServer.emit('connection', webSocket, request);
  });
});

function send(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

function sendRoom(room) {
  for (const socket of sockets) {
    if (socket.roomCode === room.code && socket.readyState === WebSocket.OPEN) {
      const visibleRoom = structuredClone(room);
      visibleRoom.developmentDeckCount = visibleRoom.developmentDeck.length;
      delete visibleRoom.developmentDeck;
      for (const player of visibleRoom.players) {
        player.developmentCardCount = player.developmentCards.length;
        if (player.id !== socket.playerId) player.developmentCards = [];
      }
      send(socket, { type: 'state', room: visibleRoom, playerId: socket.playerId });
    }
  }
}

function sendError(socket, message) {
  send(socket, { type: 'error', message });
}

function scheduleBotTurn(room) {
  const currentPlayer = room.players[room.turnIndex];
  if (room.phase !== 'playing' || !currentPlayer?.isBot || botTimers.has(room.code)) return;

  const timer = setTimeout(() => {
    botTimers.delete(room.code);
    if (rooms.get(room.code) !== room) return;

    try {
      const completed = playBotTurn(room);
      sendRoom(room);
      if (completed) scheduleBotTurn(room);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown bot error.';
      console.error(`Bot turn failed in room ${room.code}: ${message}`);
      room.log.push(`${currentPlayer.name} could not complete its turn.`);
      if (
        room.phase === 'playing' &&
        room.players[room.turnIndex]?.id === currentPlayer.id &&
        !room.awaitingStormMove &&
        Object.keys(room.awaitingDiscards).length === 0
      ) {
        applyAction(room, currentPlayer.id, { action: 'end' });
      }
      sendRoom(room);
      scheduleBotTurn(room);
    }
  }, 650);

  botTimers.set(room.code, timer);
}

function cleanName(value) {
  if (typeof value !== 'string') throw new Error('Enter a name to continue.');
  const name = value.trim().replace(/\s+/g, ' ').slice(0, 18);
  if (!name) throw new Error('Enter a name to continue.');
  return name;
}

function createCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from(randomBytes(6), (byte) => alphabet[byte % alphabet.length]).join('');
  } while (rooms.has(code));
  return code;
}

function attachPlayer(socket, room, player) {
  const priorSocket = playerSockets.get(player.id);
  if (priorSocket && priorSocket !== socket) priorSocket.close(4001, 'Reconnected in another tab');
  socket.roomCode = room.code;
  socket.playerId = player.id;
  player.connected = true;
  playerSockets.set(player.id, socket);
  sendRoom(room);
}

function handleMessage(socket, payload) {
  let message;
  try {
    message = JSON.parse(payload.toString());
  } catch {
    throw new Error('The game received an invalid message.');
  }
  if (!message || typeof message !== 'object' || typeof message.type !== 'string') {
    throw new Error('The game received an invalid message.');
  }

  if (message.type === 'create') {
    const player = { id: randomUUID(), name: cleanName(message.name) };
    const room = createRoom(createCode(), player);
    rooms.set(room.code, room);
    attachPlayer(socket, room, room.players[0]);
    return;
  }

  if (message.type === 'join') {
    const code = typeof message.code === 'string' ? message.code.trim().toUpperCase() : '';
    const room = rooms.get(code);
    if (!room) throw new Error('No crew found with that code.');
    const player = addPlayer(room, {
      id: randomUUID(),
      name: cleanName(message.name),
    });
    attachPlayer(socket, room, player);
    return;
  }

  if (message.type === 'rejoin') {
    const code = typeof message.code === 'string' ? message.code.trim().toUpperCase() : '';
    const room = rooms.get(code);
    const player = room?.players.find((member) => member.id === message.playerId);
    if (!room || !player) throw new Error('That crew session has expired. Create or join a crew again.');
    attachPlayer(socket, room, player);
    return;
  }

  if (message.type === 'action') {
    const room = rooms.get(socket.roomCode);
    if (!room || !socket.playerId) throw new Error('Join a crew before taking an action.');
    applyAction(room, socket.playerId, message);
    resolveBotDiscards(room);
    sendRoom(room);
    scheduleBotTurn(room);
    return;
  }

  throw new Error('Unknown message type.');
}

webSocketServer.on('connection', (socket) => {
  sockets.add(socket);
  socket.on('message', (payload) => {
    try {
      handleMessage(socket, payload);
    } catch (error) {
      sendError(socket, error instanceof Error ? error.message : 'The action could not be completed.');
    }
  });

  socket.on('close', () => {
    sockets.delete(socket);
    if (!socket.playerId || playerSockets.get(socket.playerId) !== socket) return;
    playerSockets.delete(socket.playerId);
    const room = rooms.get(socket.roomCode);
    const player = room?.players.find((member) => member.id === socket.playerId);
    if (player) {
      player.connected = false;
      sendRoom(room);
    }
  });
});

server.listen(port, () => {
  console.log(`Tidebound game server listening on http://localhost:${port}`);
});

function shutdown() {
  for (const timer of botTimers.values()) clearTimeout(timer);
  for (const socket of sockets) socket.close(1001, 'Server shutting down');
  webSocketServer.close();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
