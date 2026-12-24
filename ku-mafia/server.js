const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, pingInterval: 25000, pingTimeout: 20000 });
const PORT = process.env.PORT || 3000;
const rooms = new Map();
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

app.use(express.static('public'));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

function id() { return crypto.randomUUID(); }
function token() { return crypto.randomBytes(24).toString('hex'); }
function roomCode() {
  let code;
  do { code = Array.from({ length: 6 }, () => ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)]).join(''); }
  while (rooms.has(code));
  return code;
}
function cleanName(value) {
  return String(value || '').trim().replace(/[<>]/g, '').replace(/\s+/g, ' ').slice(0, 20);
}
function getRoom(code) { return rooms.get(String(code || '').toUpperCase()); }
function playerByToken(room, playerToken) {
  return [...room.players.values()].find(p => p.token === playerToken);
}
function alivePlayers(room) { return [...room.players.values()].filter(p => p.alive); }
function livingMafia(room) { return alivePlayers(room).filter(p => p.role === 'mafia'); }
function publicPlayer(p) {
  return { id: p.id, name: p.name, alive: p.alive, connected: p.connected, isHostPlayer: p.isHostPlayer };
}
function publicState(room) {
  const players = [...room.players.values()];
  return {
    code: room.code, status: room.status, phase: room.phase, day: room.day,
    players: players.map(p => ({ ...publicPlayer(p), ...(room.status === 'finished' ? { role: p.role } : {}) })),
    aliveCount: players.filter(p => p.alive).length,
    totalCount: players.length,
    settings: { mafiaCount: room.mafiaCount, nightSeconds: room.nightSeconds, discussionSeconds: room.discussionSeconds, votingSeconds: room.votingSeconds },
    deadline: room.deadline,
    announcement: room.announcement,
    lastResult: room.lastResult,
    winner: room.winner
  };
}
function sendRoom(room) { io.to(room.code).emit('state', publicState(room)); }
function privatePlayerState(room, player) {
  return {
    player: { id: player.id, name: player.name, role: player.role, alive: player.alive, isHostPlayer: player.isHostPlayer },
    mafiaTeammates: player.role === 'mafia' ? livingMafia(room).filter(p => p.id !== player.id).map(p => ({ id: p.id, name: p.name })) : [],
    phase: room.phase, status: room.status,
    targets: alivePlayers(room).filter(p => p.id !== player.id || player.role === 'doctor').map(p => ({ id: p.id, name: p.name })),
    mafiaVotes: player.role === 'mafia' ? [...room.mafiaVotes.entries()].map(([voterId, targetId]) => ({ voterId, targetId })) : [],
    myNightAction: room.nightActions.get(player.id) || null,
    myVote: room.votes.get(player.id) || null,
    announcement: room.announcement,
    lastResult: room.lastResult,
    winner: room.winner
  };
}
function sendPrivate(room) {
  for (const p of room.players.values()) {
    if (p.socketId) io.to(p.socketId).emit('private-state', privatePlayerState(room, p));
  }
}
function emitAll(room) { sendRoom(room); sendPrivate(room); }
function fail(socket, message) { socket.emit('error-message', message); }
function hostAuth(socket, room) { return !!room && socket.data.hostToken === room.hostToken && socket.data.roomCode === room.code; }
function playerAuth(socket, room) { return !!room && socket.data.playerToken && socket.data.roomCode === room.code && playerByToken(room, socket.data.playerToken); }
function hostOnly(socket, room) { if (!hostAuth(socket, room)) { fail(socket, 'Host permission required.'); return false; } return true; }
function playerOnly(socket, room) { const p = playerAuth(socket, room); if (!p) { fail(socket, 'Join this room first.'); return null; } return p; }
function clearTimer(room) { if (room.timer) clearTimeout(room.timer); room.timer = null; room.deadline = null; }
function setTimer(room, seconds, callback) {
  clearTimer(room);
  room.deadline = Date.now() + seconds * 1000;
  room.timer = setTimeout(callback, seconds * 1000);
}
function winnerCheck(room) {
  const mafia = livingMafia(room).length;
  const others = alivePlayers(room).length - mafia;
  if (mafia === 0) return 'village';
  if (mafia >= others) return 'mafia';
  return null;
}
function finishGame(room, winner, reason = 'Game completed') {
  clearTimer(room);
  room.status = 'finished'; room.phase = 'results'; room.winner = winner;
  room.announcement = reason;
  room.lastResult = { message: reason, eliminated: null };
  emitAll(room);
}
function revealElimination(room, player, reason) {
  if (!player) {
    room.lastResult = { message: reason || 'Nobody was eliminated.', eliminated: null };
    room.announcement = room.lastResult.message;
  } else {
    player.alive = false;
    room.lastResult = { message: `${player.name} was eliminated. Role: ${player.role.toUpperCase()}.`, eliminated: { id: player.id, name: player.name, role: player.role } };
    room.announcement = room.lastResult.message;
  }
  const winner = winnerCheck(room);
  if (winner) finishGame(room, winner, winner === 'village' ? 'All Mafia members have been eliminated. Village wins!' : 'Mafia have reached parity. Mafia wins!');
  else emitAll(room);
}
function resolveNight(room) {
  if (room.status !== 'playing' || room.phase !== 'night') return;
  clearTimer(room);
  const mafia = livingMafia(room);
  const counts = new Map();
  for (const [voterId, targetId] of room.mafiaVotes.entries()) {
    const voter = room.players.get(voterId), target = room.players.get(targetId);
    if (voter?.alive && voter.role === 'mafia' && target?.alive && target.role !== 'mafia') counts.set(targetId, (counts.get(targetId) || 0) + 1);
  }
  let selected = null, top = 0, tied = false;
  for (const [targetId, votes] of counts) {
    if (votes > top) { top = votes; selected = targetId; tied = false; }
    else if (votes === top) tied = true;
  }
  const majority = Math.floor(mafia.length / 2) + 1;
  const target = (!tied && top >= majority) ? room.players.get(selected) : null;
  const doctorTargetId = [...room.nightActions.values()].find(a => a?.type === 'protect')?.targetId || null;
  room.day += 1;
  room.phase = 'day';
  room.mafiaVotes.clear(); room.nightActions.clear(); room.votes.clear();
  if (target && target.id !== doctorTargetId) {
    revealElimination(room, target, `${target.name} was found eliminated. Role: ${target.role.toUpperCase()}.`);
  } else {
    room.lastResult = { message: target ? 'The Doctor saved the Mafia target. Nobody was eliminated.' : 'No Mafia majority was reached. Nobody was eliminated.', eliminated: null };
    room.announcement = room.lastResult.message;
    const winner = winnerCheck(room);
    if (winner) finishGame(room, winner);
    else emitAll(room);
  }
}
function beginNight(room) {
  if (room.status !== 'playing') return;
  room.phase = 'night'; room.announcement = 'Night has fallen. Everyone close your eyes.';
  room.mafiaVotes.clear(); room.nightActions.clear(); room.votes.clear();
  emitAll(room);
  setTimer(room, room.nightSeconds, () => resolveNight(room));
}
function beginDiscussion(room) {
  if (room.status !== 'playing') return;
  room.phase = 'discussion'; room.announcement = 'Morning has arrived. Discussion is open.';
  emitAll(room);
  setTimer(room, room.discussionSeconds, () => beginVoting(room));
}
function beginVoting(room) {
  if (room.status !== 'playing') return;
  room.phase = 'voting'; room.announcement = 'Voting has started. Choose one living player.';
  room.votes.clear(); emitAll(room);
  setTimer(room, room.votingSeconds, () => resolveVoting(room));
}
function resolveVoting(room) {
  if (room.status !== 'playing' || room.phase !== 'voting') return;
  clearTimer(room);
  const counts = new Map();
  for (const [voterId, targetId] of room.votes.entries()) {
    const voter = room.players.get(voterId), target = room.players.get(targetId);
    if (voter?.alive && target?.alive) counts.set(targetId, (counts.get(targetId) || 0) + 1);
  }
  let selected = null, top = 0, tied = false;
  for (const [targetId, count] of counts) {
    if (count > top) { top = count; selected = targetId; tied = false; }
    else if (count === top) tied = true;
  }
  room.votes.clear();
  if (!selected || tied || top === 0) {
    room.day += 0;
    room.phase = 'day'; room.lastResult = { message: 'Voting ended in a tie. Nobody was eliminated.', eliminated: null };
    room.announcement = room.lastResult.message;
    emitAll(room);
  } else {
    room.phase = 'day';
    revealElimination(room, room.players.get(selected), 'Voting result');
  }
}

io.on('connection', socket => {
  socket.on('create-room', ({ hostName } = {}) => {
    const code = roomCode(), hostToken = token();
    const room = {
      code, hostToken, hostName: cleanName(hostName) || 'Host', players: new Map(), status: 'lobby', phase: 'lobby', day: 0,
      mafiaCount: 2, mafiaCountConfigured: false, nightSeconds: 45, discussionSeconds: 90, votingSeconds: 30,
      deadline: null, timer: null, announcement: 'Waiting for players to join.', lastResult: null, winner: null,
      mafiaVotes: new Map(), nightActions: new Map(), votes: new Map(), createdAt: Date.now()
    };
    rooms.set(code, room);
    socket.data.roomCode = code; socket.data.hostToken = hostToken;
    socket.join(code);
    socket.emit('room-created', { code, hostToken, hostName: room.hostName, state: publicState(room) });
    sendRoom(room);
  });

  socket.on('host-reconnect', ({ code, hostToken } = {}) => {
    const room = getRoom(code);
    if (!room || room.hostToken !== hostToken) return fail(socket, 'Host session not found.');
    socket.data.roomCode = room.code; socket.data.hostToken = hostToken; socket.join(room.code);
    socket.emit('host-reconnected', { state: publicState(room) });
  });

  socket.on('join-room', ({ code, name, playerToken } = {}) => {
    const room = getRoom(code), safeName = cleanName(name);
    if (!room) return fail(socket, 'Room not found. Check the code.');
    if (!safeName) return fail(socket, 'Enter a name first.');
    if (room.status !== 'lobby') return fail(socket, 'This game has already started.');
    const existing = playerToken ? playerByToken(room, playerToken) : null;
    if (existing) {
      existing.socketId = socket.id; existing.connected = true;
      socket.data.roomCode = room.code; socket.data.playerToken = existing.token; socket.join(room.code);
      socket.emit('joined-room', { playerToken: existing.token, playerId: existing.id, state: publicState(room) });
      emitAll(room); return;
    }
    if (room.players.size >= 60) return fail(socket, 'This room is full (60 players maximum).');
    if ([...room.players.values()].some(p => p.name.toLowerCase() === safeName.toLowerCase())) return fail(socket, 'That name is already in use. Choose another name.');
    const p = { id: id(), token: token(), name: safeName, role: null, alive: true, connected: true, socketId: socket.id, isHostPlayer: false };
    room.players.set(p.id, p);
    socket.data.roomCode = room.code; socket.data.playerToken = p.token; socket.join(room.code);
    socket.emit('joined-room', { playerToken: p.token, playerId: p.id, state: publicState(room) });
    emitAll(room);
  });

  socket.on('reconnect-player', ({ code, playerToken } = {}) => {
    const room = getRoom(code), p = room && playerByToken(room, playerToken);
    if (!p) return fail(socket, 'Player session not found. Rejoin with your room code.');
    p.socketId = socket.id; p.connected = true;
    socket.data.roomCode = room.code; socket.data.playerToken = p.token; socket.join(room.code);
    socket.emit('player-reconnected', { state: publicState(room), privateState: privatePlayerState(room, p) });
    emitAll(room);
  });

  socket.on('host-settings', settings => {
    const room = getRoom(socket.data.roomCode); if (!hostOnly(socket, room)) return;
    if (room.status !== 'lobby') return fail(socket, 'Settings cannot change after the game starts.');
    const mafiaCount = Number(settings?.mafiaCount);
    if (!Number.isInteger(mafiaCount) || mafiaCount < 1 || mafiaCount > 15) return fail(socket, 'Mafia count must be between 1 and 15.');
    room.mafiaCount = mafiaCount; room.mafiaCountConfigured = true;
    room.nightSeconds = Math.max(20, Math.min(120, Number(settings.nightSeconds) || 45));
    room.discussionSeconds = Math.max(30, Math.min(300, Number(settings.discussionSeconds) || 90));
    room.votingSeconds = Math.max(15, Math.min(120, Number(settings.votingSeconds) || 30));
    sendRoom(room);
  });

  socket.on('start-game', () => {
    const room = getRoom(socket.data.roomCode); if (!hostOnly(socket, room)) return;
    const players = [...room.players.values()];
    if (!room.mafiaCountConfigured) room.mafiaCount = Math.max(2, Math.round(players.length / 5));
    if (room.status !== 'lobby') return fail(socket, 'Game has already started.');
    if (players.length < 5) return fail(socket, 'At least 5 players are required.');
    if (room.mafiaCount >= players.length - 1) return fail(socket, 'There must be at least one non-Mafia player.');
    const shuffled = [...players].sort(() => Math.random() - 0.5);
    shuffled.forEach((p, i) => { p.role = i < room.mafiaCount ? 'mafia' : 'villager'; });
    const doctor = shuffled.find(p => p.role === 'villager');
    doctor.role = 'doctor';
    room.status = 'playing'; room.day = 0; room.phase = 'ready'; room.announcement = 'Roles have been assigned. Host, start the first night.';
    emitAll(room);
  });

  socket.on('host-action', ({ action } = {}) => {
    const room = getRoom(socket.data.roomCode); if (!hostOnly(socket, room)) return;
    if (room.status !== 'playing') return fail(socket, 'There is no active game.');
    if (action === 'night') beginNight(room);
    else if (action === 'day') { clearTimer(room); beginDiscussion(room); }
    else if (action === 'voting') { clearTimer(room); beginVoting(room); }
    else if (action === 'end-game') finishGame(room, 'host', 'The host ended the game. Final roles are revealed.');
    else if (action === 'resolve-night' && room.phase === 'night') resolveNight(room);
    else if (action === 'resolve-voting' && room.phase === 'voting') resolveVoting(room);
    else fail(socket, 'Unknown or unavailable host action.');
  });

  socket.on('mafia-chat', ({ message } = {}) => {
    const room = getRoom(socket.data.roomCode), p = playerOnly(socket, room); if (!p) return;
    if (room.status !== 'playing' || room.phase !== 'night' || !p.alive || p.role !== 'mafia') return fail(socket, 'Mafia chat is available to living Mafia during the night only.');
    const text = String(message || '').trim().slice(0, 240); if (!text) return;
    const payload = { playerName: p.name, message: text, at: Date.now() };
    for (const m of livingMafia(room)) if (m.socketId) io.to(m.socketId).emit('mafia-chat-message', payload);
  });

  socket.on('mafia-vote', ({ targetId } = {}) => {
    const room = getRoom(socket.data.roomCode), p = playerOnly(socket, room); if (!p) return;
    const target = room.players.get(targetId);
    if (room.phase !== 'night' || !p.alive || p.role !== 'mafia' || !target?.alive || target.role === 'mafia') return fail(socket, 'Invalid Mafia target.');
    room.mafiaVotes.set(p.id, target.id);
    sendPrivate(room);
    const doctorAlive = alivePlayers(room).some(x => x.role === 'doctor');
    const doctorSubmitted = [...room.nightActions.values()].some(a => a?.type === 'protect');
    if (room.mafiaVotes.size >= livingMafia(room).length && (!doctorAlive || doctorSubmitted)) resolveNight(room);
  });

  socket.on('doctor-protect', ({ targetId } = {}) => {
    const room = getRoom(socket.data.roomCode), p = playerOnly(socket, room); if (!p) return;
    const target = room.players.get(targetId);
    if (room.phase !== 'night' || !p.alive || p.role !== 'doctor' || !target?.alive) return fail(socket, 'Invalid protection target.');
    room.nightActions.set(p.id, { type: 'protect', targetId: target.id });
    socket.emit('action-confirmed', 'Protection submitted.');
    sendPrivate(room);
  });

  socket.on('cast-vote', ({ targetId } = {}) => {
    const room = getRoom(socket.data.roomCode), p = playerOnly(socket, room); if (!p) return;
    const target = room.players.get(targetId);
    if (room.phase !== 'voting' || !p.alive || !target?.alive || p.id === target.id) return fail(socket, 'Invalid vote.');
    room.votes.set(p.id, target.id);
    socket.emit('action-confirmed', 'Your vote has been submitted.');
    sendPrivate(room);
    if (room.votes.size >= alivePlayers(room).length) resolveVoting(room);
  });

  socket.on('host-remove-player', ({ playerId } = {}) => {
    const room = getRoom(socket.data.roomCode); if (!hostOnly(socket, room)) return;
    if (room.status !== 'lobby') return fail(socket, 'Players can only be removed from the lobby.');
    const p = room.players.get(playerId); if (!p) return;
    if (p.socketId) io.to(p.socketId).emit('removed-from-room');
    room.players.delete(playerId); emitAll(room);
  });

  socket.on('disconnect', () => {
    const room = getRoom(socket.data.roomCode); if (!room) return;
    const p = playerAuth(socket, room);
    if (p && p.socketId === socket.id) { p.connected = false; p.socketId = null; emitAll(room); }
  });
});

// Expire abandoned lobby rooms after 6 hours; finished rooms after 2 hours.
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const age = now - room.createdAt;
    if ((room.status === 'lobby' && age > 6 * 60 * 60 * 1000) || (room.status === 'finished' && age > 2 * 60 * 60 * 1000)) {
      clearTimer(room); rooms.delete(code);
    }
  }
}, 10 * 60 * 1000).unref();

server.listen(PORT, () => console.log(`KU Mafia server running at http://localhost:${PORT}`));
