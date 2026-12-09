const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// Game state
const rooms = {};

// Generate a random 4-letter room code
function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 4; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

// Spawn positions around the arena
const spawnPoints = [
    { x: -30, z: -30, rotY: Math.PI / 4 },
    { x: 30, z: 30, rotY: -Math.PI * 3 / 4 },
    { x: -30, z: 30, rotY: Math.PI * 3 / 4 },
    { x: 30, z: -30, rotY: -Math.PI / 4 },
    { x: 0, z: -45, rotY: 0 },
    { x: 0, z: 45, rotY: Math.PI },
    { x: -45, z: 0, rotY: Math.PI / 2 },
    { x: 45, z: 0, rotY: -Math.PI / 2 }
];

const carColors = [
    0x3b82f6, // Blue
    0x10b981, // Green
    0xf59e0b, // Yellow
    0x8b5cf6, // Purple
    0xec4899, // Pink
    0x06b6d4, // Cyan
    0xf97316, // Orange
    0x6366f1  // Indigo
];

io.on('connection', (socket) => {
    console.log(`Player connected: ${socket.id}`);

    // Create a new room
    socket.on('createRoom', (playerName) => {
        let roomCode = generateRoomCode();
        while (rooms[roomCode]) {
            roomCode = generateRoomCode();
        }

        rooms[roomCode] = {
            id: roomCode,
            players: {},
            oniId: socket.id,
            lastTagTime: 0,
            gameTime: 180,
            isPlaying: true
        };

        joinRoomLogic(socket, roomCode, playerName || 'Player 1');
    });

    // Join an existing room
    socket.on('joinRoom', ({ roomCode, playerName }) => {
        const code = (roomCode || '').toUpperCase().trim();
        if (!rooms[code]) {
            socket.emit('errorMsg', 'ルームが見つかりません。コードを確認してください。');
            return;
        }
        if (Object.keys(rooms[code].players).length >= 8) {
            socket.emit('errorMsg', 'ルームが満員です（最大8人）。');
            return;
        }
        joinRoomLogic(socket, code, playerName || 'Guest');
    });

    function joinRoomLogic(socket, roomCode, playerName) {
        socket.join(roomCode);
        socket.roomCode = roomCode;
        const room = rooms[roomCode];
        const playerCount = Object.keys(room.players).length;
        const spawn = spawnPoints[playerCount % spawnPoints.length];

        if (!room.oniId || !room.players[room.oniId]) {
            room.oniId = socket.id;
        }

        room.players[socket.id] = {
            id: socket.id,
            name: playerName.substring(0, 12),
            x: spawn.x,
            y: 0.6,
            z: spawn.z,
            rotY: spawn.rotY,
            speed: 0,
            color: carColors[playerCount % carColors.length],
            isOni: room.oniId === socket.id,
            score: 0,
            boost: 100
        };

        socket.emit('roomJoined', {
            roomCode,
            playerId: socket.id,
            players: room.players,
            oniId: room.oniId
        });

        socket.to(roomCode).emit('playerJoined', room.players[socket.id]);
    }

    // Handle player movement updates
    socket.on('playerUpdate', (data) => {
        const roomCode = socket.roomCode;
        if (!roomCode || !rooms[roomCode] || !rooms[roomCode].players[socket.id]) return;

        const player = rooms[roomCode].players[socket.id];
        player.x = data.x;
        player.y = data.y;
        player.z = data.z;
        player.rotY = data.rotY;
        player.speed = data.speed;
        player.boost = data.boost;

        socket.to(roomCode).emit('playerMoved', {
            id: socket.id,
            x: player.x,
            y: player.y,
            z: player.z,
            rotY: player.rotY,
            speed: player.speed
        });

        const room = rooms[roomCode];
        if (room.oniId === socket.id) {
            const now = Date.now();
            if (now - room.lastTagTime > 2500) {
                for (const otherId in room.players) {
                    if (otherId === socket.id) continue;
                    const other = room.players[otherId];
                    const dx = player.x - other.x;
                    const dz = player.z - other.z;
                    const distSq = dx * dx + dz * dz;

                    if (distSq < 13.0) {
                        room.oniId = otherId;
                        room.lastTagTime = now;
                        player.isOni = false;
                        other.isOni = true;

                        io.to(roomCode).emit('oniChanged', {
                            newOniId: otherId,
                            oldOniId: socket.id,
                            newOniName: other.name,
                            oldOniName: player.name
                        });
                        break;
                    }
                }
            }
        }
    });

    // Reset match
    socket.on('restartGame', () => {
        const roomCode = socket.roomCode;
        if (!roomCode || !rooms[roomCode]) return;
        const room = rooms[roomCode];
        room.gameTime = 180;
        let idx = 0;
        for (const pid in room.players) {
            const spawn = spawnPoints[idx % spawnPoints.length];
            room.players[pid].x = spawn.x;
            room.players[pid].z = spawn.z;
            room.players[pid].rotY = spawn.rotY;
            room.players[pid].score = 0;
            idx++;
        }
        io.to(roomCode).emit('gameRestarted', room.players);
    });

    // Handle disconnect
    socket.on('disconnect', () => {
        const roomCode = socket.roomCode;
        if (roomCode && rooms[roomCode]) {
            const room = rooms[roomCode];
            delete room.players[socket.id];
            io.to(roomCode).emit('playerLeft', socket.id);

            const remainingIds = Object.keys(room.players);
            if (remainingIds.length === 0) {
                delete rooms[roomCode];
            } else if (room.oniId === socket.id) {
                const nextOni = remainingIds[0];
                room.oniId = nextOni;
                room.players[nextOni].isOni = true;
                io.to(roomCode).emit('oniChanged', {
                    newOniId: nextOni,
                    oldOniId: socket.id,
                    newOniName: room.players[nextOni].name,
                    oldOniName: '切断されたプレイヤー'
                });
            }
        }
    });
});

// Game loop tick (1 second interval)
setInterval(() => {
    for (const roomCode in rooms) {
        const room = rooms[roomCode];
        const playerIds = Object.keys(room.players);
        if (playerIds.length > 0 && room.gameTime > 0) {
            room.gameTime -= 1;
            for (const pid of playerIds) {
                if (pid !== room.oniId) {
                    room.players[pid].score += 10;
                }
            }
            io.to(roomCode).emit('timerTick', {
                gameTime: room.gameTime,
                scores: Object.fromEntries(playerIds.map(id => [id, room.players[id].score]))
            });
        }
    }
}, 1000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
