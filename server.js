const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3000;
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/style.css', (req, res) => {
  res.sendFile(path.join(__dirname, 'style.css'));
});

app.get('/app.js', (req, res) => {
  res.sendFile(path.join(__dirname, 'app.js'));
});
app.get('/health', (_, res) => res.json({ ok: true }));

const rooms = new Map();
const quizQuestions = [
  { q: 'Planet terbesar di tata surya adalah ...', a: ['Mars', 'Jupiter', 'Venus', 'Merkurius'], correct: 1 },
  { q: 'Hewan tercepat di darat adalah ...', a: ['Singa', 'Kuda', 'Cheetah', 'Rusa'], correct: 2 },
  { q: 'Ibukota Jepang adalah ...', a: ['Kyoto', 'Osaka', 'Tokyo', 'Nagoya'], correct: 2 },
  { q: 'Berapa hasil 12 × 8?', a: ['86', '96', '108', 'elly'], correct: 1 },
  { q: 'Samudra terbesar di dunia adalah ...', a: ['Atlantik', 'Hindia', 'Arktik', 'Pasifik'], correct: 3 },
  { q: 'Gas yang paling banyak di atmosfer bumi adalah ...', a: ['Oksigen', 'Nitrogen', 'Karbon dioksida', 'Hidrogen'], correct: 1 },
  { q: 'Satuan dasar arus listrik adalah ...', a: ['Volt', 'Watt', 'Ampere', 'Ohm'], correct: 2 },
  { q: 'Benua terbesar adalah ...', a: ['Afrika', 'Asia', 'Eropa', 'Amerika Selatan'], correct: 1 }
];
const challenges = [
  'Sebutkan 3 hal yang bikin kamu tertawa.', 'Ceritakan pengalaman paling memalukanmu.',
  'Tirukan suara hewan selama 5 detik.', 'Sebutkan 3 makanan yang tidak akan kamu tolak.',
  'Berikan satu pujian tulus untuk lawan mainmu.', 'Coba bicara tanpa menutup mulut selama 10 detik.',
  'Sebutkan 3 tempat yang ingin kamu kunjungi.', 'Ceritakan satu kebiasaan unikmu.'
];
function cleanName(s) { return String(s || 'Player').trim().slice(0, 18) || 'Player'; }
function roomCode() { return Math.random().toString(36).slice(2, 6).toUpperCase(); }
function publicRoom(room) {
  return { code: room.code, players: room.players.map(p => ({ id: p.id, name: p.name, score: p.score })), game: room.game, state: room.state };
}
function emitRoom(room) { io.to(room.code).emit('room:update', publicRoom(room)); }
function getRoom(socket) { return socket.data.room ? rooms.get(socket.data.room) : null; }
function currentPlayer(room, socket) { return room && room.players.find(p => p.id === socket.id); }
function startGame(room, game) {
  room.game = game;
  room.state = { status: 'playing', round: 1, board: Array(9).fill(''), turn: room.players[0].id, winner: null, message: '',
    reaction: { phase: 'waiting', startedAt: null, ready: [] }, quiz: { index: 0, question: null, answers: {}, used: [] }, challenge: { index: 0, done: [] } };
  if (game === 'quiz') nextQuestion(room);
  if (game === 'reaction') room.state.reaction.phase = 'waiting';
}
function nextQuestion(room) {
  const q = quizQuestions[Math.floor(Math.random() * quizQuestions.length)];
  room.state.quiz.question = q;
  room.state.quiz.answers = {};
  room.state.quiz.index++;
}
function finishRound(room, winnerId, message) {
  room.state.status = 'finished'; room.state.winner = winnerId || null; room.state.message = message;
  if (winnerId) { const p = room.players.find(x => x.id === winnerId); if (p) p.score += 1; }
  emitRoom(room);
}
io.on('connection', socket => {
  socket.on('room:create', ({ name }, cb = () => {}) => {
    let code; do { code = roomCode(); } while (rooms.has(code));
    const room = { code, players: [{ id: socket.id, name: cleanName(name), score: 0 }], game: null, state: { status: 'lobby' } };
    rooms.set(code, room); socket.join(code); socket.data.room = code;
    cb({ ok: true, room: publicRoom(room) }); emitRoom(room);
  });
  socket.on('room:join', ({ code, name }, cb = () => {}) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return cb({ ok: false, error: 'Room tidak ditemukan. Periksa kembali kodenya.' });
    if (room.players.length >= 2) return cb({ ok: false, error: 'Room sudah penuh.' });
    if (room.players.some(p => p.id === socket.id)) return cb({ ok: true, room: publicRoom(room) });
    room.players.push({ id: socket.id, name: cleanName(name), score: 0 });
    socket.join(room.code); socket.data.room = room.code;
    cb({ ok: true, room: publicRoom(room) }); emitRoom(room);
  });
  socket.on('game:start', ({ game }) => {
    const room = getRoom(socket); if (!room || room.players.length !== 2 || !currentPlayer(room, socket)) return;
    if (!['tictactoe', 'reaction', 'quiz', 'couple'].includes(game)) return;
    startGame(room, game); emitRoom(room);
  });
  socket.on('ttt:move', ({ index }) => {
    const room = getRoom(socket); if (!room || room.game !== 'tictactoe' || room.state.status !== 'playing') return;
    const player = currentPlayer(room, socket); if (!player || room.state.turn !== socket.id || !Number.isInteger(index) || index < 0 || index > 8 || room.state.board[index]) return;
    const mark = room.players[0].id === socket.id ? 'X' : 'O'; room.state.board[index] = mark;
    const b = room.state.board; const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    const win = lines.some(([a,c,d]) => b[a] && b[a] === b[c] && b[c] === b[d]);
    if (win) finishRound(room, socket.id, `${player.name} menang!`);
    else if (b.every(Boolean)) finishRound(room, null, 'Seri! Kalian sama kuat.');
    else { room.state.turn = room.players.find(p => p.id !== socket.id).id; emitRoom(room); }
  });
  socket.on('reaction:ready', () => {
    const room = getRoom(socket); if (!room || room.game !== 'reaction' || room.state.status !== 'playing') return;
    const r = room.state.reaction; if (!r.ready.includes(socket.id)) r.ready.push(socket.id);
    if (r.ready.length === 2 && r.phase === 'waiting') {
      r.phase = 'countdown'; emitRoom(room);
      setTimeout(() => { const live = rooms.get(room.code); if (!live || live.game !== 'reaction' || live.state.status !== 'playing') return; live.state.reaction.phase = 'go'; live.state.reaction.startedAt = Date.now(); emitRoom(live); }, 1800 + Math.random() * 2200);
    } else emitRoom(room);
  });
  socket.on('reaction:tap', () => {
    const room = getRoom(socket); if (!room || room.game !== 'reaction' || room.state.status !== 'playing') return;
    const r = room.state.reaction; if (r.phase === 'go') finishRound(room, socket.id, `${currentPlayer(room, socket).name} paling cepat!`);
    else if (r.phase === 'waiting' || r.phase === 'countdown') { r.phase = 'false'; finishRound(room, room.players.find(p => p.id !== socket.id).id, 'Terlalu cepat! Lawan menang.'); }
  });
  socket.on('quiz:answer', ({ answer }) => {
    const room = getRoom(socket); if (!room || room.game !== 'quiz' || room.state.status !== 'playing') return;
    if (!Number.isInteger(answer) || answer < 0 || answer > 3 || room.state.quiz.answers[socket.id] !== undefined) return;
    const q = room.state.quiz.question; room.state.quiz.answers[socket.id] = answer;
    if (Object.keys(room.state.quiz.answers).length === 2) {
      const ids = room.players.map(p => p.id); const correct = q.correct;
      const winners = ids.filter(id => room.state.quiz.answers[id] === correct);
      winners.forEach(id => { const p = room.players.find(x => x.id === id); p.score += 1; });
      room.state.quiz.last = { correct, answers: room.state.quiz.answers, winners };
      room.state.status = 'questionDone'; emitRoom(room);
    } else emitRoom(room);
  });
  socket.on('quiz:next', () => {
    const room = getRoom(socket); if (!room || room.game !== 'quiz' || room.state.status !== 'questionDone') return;
    if (room.state.quiz.index >= 5) { room.state.status = 'finished'; room.state.winner = room.players[0].score === room.players[1].score ? null : room.players.reduce((a,b) => a.score > b.score ? a : b).id; room.state.message = 'Quiz selesai!'; }
    else { room.state.status = 'playing'; nextQuestion(room); }
    emitRoom(room);
  });
  socket.on('couple:next', () => {
    const room = getRoom(socket); if (!room || room.game !== 'couple' || room.state.status !== 'playing') return;
    room.state.challenge.index = (room.state.challenge.index + 1) % challenges.length; room.state.challenge.done = []; emitRoom(room);
  });
  socket.on('couple:done', () => {
    const room = getRoom(socket); if (!room || room.game !== 'couple' || room.state.status !== 'playing') return;
    if (!room.state.challenge.done.includes(socket.id)) { room.state.challenge.done.push(socket.id); const p = currentPlayer(room, socket); if (p) p.score++; emitRoom(room); }
  });
  socket.on('game:again', () => {
    const room = getRoom(socket); if (!room || room.players.length !== 2) return;
    room.players.forEach(p => p.score = 0); startGame(room, room.game); emitRoom(room);
  });
  socket.on('disconnect', () => {
    const room = getRoom(socket); if (!room) return;
    room.players = room.players.filter(p => p.id !== socket.id);
    if (!room.players.length) rooms.delete(room.code);
    else { room.state = { status: 'lobby', message: 'Lawan terputus. Bagikan kode room untuk mengundang pemain lagi.' }; room.game = null; emitRoom(room); }
  });
});
server.listen(PORT, () => console.log(`DUO ARENA running on port ${PORT}`));
