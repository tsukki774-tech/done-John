import * as THREE from 'three';

const socket = io();

// DOM Elements
const lobbyOverlay = document.getElementById('lobby-overlay');
const hud = document.getElementById('hud');
const playerNameInput = document.getElementById('player-name');
const createRoomBtn = document.getElementById('create-room-btn');
const joinRoomBtn = document.getElementById('join-room-btn');
const roomCodeInput = document.getElementById('room-code-input');
const errorMessage = document.getElementById('error-message');
const displayRoomCode = document.getElementById('display-room-code');
const copyCodeBtn = document.getElementById('copy-code-btn');
const statusBanner = document.getElementById('status-banner');
const timerDisplay = document.getElementById('timer-display');
const announcement = document.getElementById('announcement');
const playerListEl = document.getElementById('player-list');
const boostBar = document.getElementById('boost-bar');
const speedValue = document.getElementById('speed-value');
const resultOverlay = document.getElementById('result-overlay');
const finalRankings = document.getElementById('final-rankings');
const restartBtn = document.getElementById('restart-btn');
const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');

// Game state
let myId = null;
let currentOniId = null;
let playersData = {};
const carMeshes = {};
const obstacles = [];
const ARENA_SIZE = 140;

// Car Physics state
const carState = {
    x: 0,
    y: 0.6,
    z: 0,
    rotY: 0,
    speed: 0,
    boost: 100
};

// Keyboard & Touch inputs
const keys = {
    w: false, a: false, s: false, d: false,
    ArrowUp: false, ArrowLeft: false, ArrowDown: false, ArrowRight: false,
    Space: false, Shift: false
};

const touchInputs = {
    left: false,
    right: false,
    gas: false,
    brake: false,
    boost: false,
    drift: false
};

window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') keys.Space = true;
    if (e.key === 'Shift') keys.Shift = true;
    if (keys.hasOwnProperty(e.key)) keys[e.key] = true;
    if (keys.hasOwnProperty(e.key.toLowerCase())) keys[e.key.toLowerCase()] = true;
});

window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') keys.Space = false;
    if (e.key === 'Shift') keys.Shift = false;
    if (keys.hasOwnProperty(e.key)) keys[e.key] = false;
    if (keys.hasOwnProperty(e.key.toLowerCase())) keys[e.key.toLowerCase()] = false;
});

// Bind multi-touch buttons for mobile
function bindTouchButton(elementId, inputKey) {
    const btn = document.getElementById(elementId);
    if (!btn) return;

    const press = (e) => {
        e.preventDefault();
        touchInputs[inputKey] = true;
        btn.classList.add('active');
    };
    const release = (e) => {
        e.preventDefault();
        touchInputs[inputKey] = false;
        btn.classList.remove('active');
    };

    btn.addEventListener('touchstart', press, { passive: false });
    btn.addEventListener('touchend', release, { passive: false });
    btn.addEventListener('touchcancel', release, { passive: false });
    btn.addEventListener('mousedown', press);
    btn.addEventListener('mouseup', release);
    btn.addEventListener('mouseleave', release);
}

bindTouchButton('btn-left', 'left');
bindTouchButton('btn-right', 'right');
bindTouchButton('btn-gas', 'gas');
bindTouchButton('btn-brake', 'brake');
bindTouchButton('btn-boost', 'boost');
bindTouchButton('btn-drift', 'drift');

// Lobby Events
createRoomBtn.addEventListener('click', () => {
    const name = playerNameInput.value.trim() || 'ホスト';
    socket.emit('createRoom', name);
});

joinRoomBtn.addEventListener('click', () => {
    const name = playerNameInput.value.trim() || 'ゲスト';
    const roomCode = roomCodeInput.value.trim();
    if (roomCode.length !== 4) {
        errorMessage.textContent = '4桁のルームコードを入力してください。';
        return;
    }
    socket.emit('joinRoom', { roomCode, playerName: name });
});

copyCodeBtn.addEventListener('click', () => {
    if (navigator.clipboard) {
        navigator.clipboard.writeText(displayRoomCode.textContent);
    }
    copyCodeBtn.textContent = '✅';
    setTimeout(() => copyCodeBtn.textContent = '📋', 1500);
});

restartBtn.addEventListener('click', () => {
    socket.emit('restartGame');
});

// --- THREE.JS SETUP ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);
scene.fog = new THREE.FogExp2(0x0f172a, 0.0045);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 500);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // Optimized for mobile Retina screens
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.domElement.id = 'game-canvas';
document.body.appendChild(renderer.domElement);

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// Lights
const ambientLight = new THREE.AmbientLight(0xffffff, 0.65);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
dirLight.position.set(60, 100, 40);
dirLight.castShadow = true;
dirLight.shadow.camera.left = -150;
dirLight.shadow.camera.right = 150;
dirLight.shadow.camera.top = 150;
dirLight.shadow.camera.bottom = -150;
dirLight.shadow.mapSize.width = 1024;
dirLight.shadow.mapSize.height = 1024;
scene.add(dirLight);

// Ground & Grid
const groundGeo = new THREE.PlaneGeometry(ARENA_SIZE * 2, ARENA_SIZE * 2);
const groundMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const gridHelper = new THREE.GridHelper(ARENA_SIZE * 2, 40, 0x38bdf8, 0x334155);
gridHelper.position.y = 0.02;
scene.add(gridHelper);

// Arena Boundary Walls
function buildArenaWalls() {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x0284c7, emissiveIntensity: 0.2 });
    const wallHeight = 5;
    const thickness = 4;
    const fullLen = ARENA_SIZE * 2 + thickness;

    const wallConfigs = [
        { x: 0, z: -ARENA_SIZE, w: fullLen, d: thickness },
        { x: 0, z: ARENA_SIZE, w: fullLen, d: thickness },
        { x: -ARENA_SIZE, z: 0, w: thickness, d: fullLen },
        { x: ARENA_SIZE, z: 0, w: thickness, d: fullLen }
    ];

    wallConfigs.forEach(cfg => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(cfg.w, wallHeight, cfg.d), wallMat);
        mesh.position.set(cfg.x, wallHeight / 2, cfg.z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);
    });
}
buildArenaWalls();

// City Obstacles
function buildCityObstacles() {
    const obstacleCoords = [
        { x: 0, z: 0, w: 14, d: 14, h: 16, color: 0x475569 },
        { x: -45, z: -45, w: 16, d: 16, h: 22, color: 0x334155 },
        { x: 45, z: -45, w: 16, d: 16, h: 20, color: 0x334155 },
        { x: -45, z: 45, w: 16, d: 16, h: 18, color: 0x334155 },
        { x: 45, z: 45, w: 16, d: 16, h: 24, color: 0x334155 },
        { x: -85, z: 0, w: 12, d: 24, h: 14, color: 0x475569 },
        { x: 85, z: 0, w: 12, d: 24, h: 14, color: 0x475569 },
        { x: 0, z: -85, w: 24, d: 12, h: 14, color: 0x475569 },
        { x: 0, z: 85, w: 24, d: 12, h: 14, color: 0x475569 }
    ];

    obstacleCoords.forEach(ob => {
        const geo = new THREE.BoxGeometry(ob.w, ob.h, ob.d);
        const mat = new THREE.MeshStandardMaterial({ color: ob.color, roughness: 0.6 });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(ob.x, ob.h / 2, ob.z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);

        const trimGeo = new THREE.BoxGeometry(ob.w + 0.3, 0.5, ob.d + 0.3);
        const trimMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
        const trim = new THREE.Mesh(trimGeo, trimMat);
        trim.position.set(ob.x, ob.h - 1, ob.z);
        scene.add(trim);

        obstacles.push({
            minX: ob.x - ob.w / 2 - 1.6,
            maxX: ob.x + ob.w / 2 + 1.6,
            minZ: ob.z - ob.d / 2 - 1.6,
            maxZ: ob.z + ob.d / 2 + 1.6,
            x: ob.x,
            z: ob.z,
            w: ob.w,
            d: ob.d
        });
    });
}
buildCityObstacles();

// Create 3D Car Mesh
function createCarMesh(player) {
    const group = new THREE.Group();

    const bodyGeo = new THREE.BoxGeometry(2.2, 0.8, 4.2);
    const bodyMat = new THREE.MeshStandardMaterial({
        color: player.isOni ? 0xef4444 : player.color,
        roughness: 0.3,
        metalness: 0.4
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.5;
    body.castShadow = true;
    group.add(body);

    const cabinGeo = new THREE.BoxGeometry(1.7, 0.65, 2.1);
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1 });
    const cabin = new THREE.Mesh(cabinGeo, cabinMat);
    cabin.position.set(0, 1.15, -0.2);
    cabin.castShadow = true;
    group.add(cabin);

    const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.35, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x09090b });
    const wheelPositions = [
        [-1.15, 0.45, 1.3],
        [1.15, 0.45, 1.3],
        [-1.15, 0.45, -1.3],
        [1.15, 0.45, -1.3]
    ];
    wheelPositions.forEach(pos => {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(...pos);
        group.add(w);
    });

    const lightGeo = new THREE.BoxGeometry(0.4, 0.2, 0.1);
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const leftLight = new THREE.Mesh(lightGeo, lightMat);
    leftLight.position.set(-0.7, 0.55, 2.11);
    const rightLight = new THREE.Mesh(lightGeo, lightMat);
    rightLight.position.set(0.7, 0.55, 2.11);
    group.add(leftLight, rightLight);

    const beaconGeo = new THREE.CylinderGeometry(0.35, 0.45, 0.5, 16);
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(0, 1.75, -0.2);
    beacon.visible = player.isOni;
    group.add(beacon);

    // Name Tag Sprite
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.beginPath();
    ctx.roundRect(16, 10, 224, 44, 12);
    ctx.fill();
    ctx.font = 'bold 24px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(player.name, 128, 40);

    const texture = new THREE.CanvasTexture(canvas);
    const spriteMat = new THREE.SpriteMaterial({ map: texture });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(0, 2.7, 0);
    sprite.scale.set(4, 1, 1);
    group.add(sprite);

    group.userData = { body, beacon, originalColor: player.color };
    group.position.set(player.x, 0, player.z);
    group.rotation.y = player.rotY;

    scene.add(group);
    return group;
}

function updateCarAppearance(playerId, isOni) {
    const mesh = carMeshes[playerId];
    if (!mesh) return;
    mesh.userData.beacon.visible = isOni;
    mesh.userData.body.material.color.setHex(isOni ? 0xef4444 : mesh.userData.originalColor);
}

// --- SOCKET EVENTS ---
socket.on('errorMsg', (msg) => {
    errorMessage.textContent = msg;
});

socket.on('roomJoined', ({ roomCode, playerId, players, oniId }) => {
    myId = playerId;
    currentOniId = oniId;
    playersData = players;

    lobbyOverlay.classList.add('hidden');
    hud.classList.remove('hidden');
    displayRoomCode.textContent = roomCode;

    for (const id in carMeshes) {
        scene.remove(carMeshes[id]);
        delete carMeshes[id];
    }

    for (const pid in players) {
        carMeshes[pid] = createCarMesh(players[pid]);
    }

    const me = players[myId];
    carState.x = me.x;
    carState.z = me.z;
    carState.rotY = me.rotY;

    updateRoleUI();
    updateScoreboard();
});

socket.on('playerJoined', (player) => {
    playersData[player.id] = player;
    carMeshes[player.id] = createCarMesh(player);
    showAnnouncement(`${player.name} が参戦！`);
    updateScoreboard();
});

socket.on('playerMoved', (data) => {
    if (!playersData[data.id]) return;
    playersData[data.id].x = data.x;
    playersData[data.id].z = data.z;
    playersData[data.id].rotY = data.rotY;
    playersData[data.id].speed = data.speed;
});

socket.on('oniChanged', ({ newOniId, newOniName }) => {
    currentOniId = newOniId;
    for (const pid in playersData) {
        playersData[pid].isOni = (pid === newOniId);
        updateCarAppearance(pid, pid === newOniId);
    }
    updateRoleUI();
    updateScoreboard();
    showAnnouncement(`🚨 ${newOniName} が【鬼】になった！`);
});

socket.on('timerTick', ({ gameTime, scores }) => {
    const mins = String(Math.floor(gameTime / 60)).padStart(2, '0');
    const secs = String(gameTime % 60).padStart(2, '0');
    timerDisplay.textContent = `${mins}:${secs}`;

    for (const pid in scores) {
        if (playersData[pid]) {
            playersData[pid].score = scores[pid];
        }
    }
    updateScoreboard();

    if (gameTime <= 0) {
        showResults();
    }
});

socket.on('gameRestarted', (players) => {
    playersData = players;
    resultOverlay.classList.add('hidden');
    const me = players[myId];
    if (me) {
        carState.x = me.x;
        carState.z = me.z;
        carState.rotY = me.rotY;
        carState.speed = 0;
        carState.boost = 100;
    }
    updateScoreboard();
});

socket.on('playerLeft', (pid) => {
    if (carMeshes[pid]) {
        scene.remove(carMeshes[pid]);
        delete carMeshes[pid];
    }
    delete playersData[pid];
    updateScoreboard();
});

function updateRoleUI() {
    const amIOni = (myId === currentOniId);
    if (amIOni) {
        statusBanner.textContent = '👹 あなたは【鬼】！体当たりしろ！';
        statusBanner.className = 'status-banner oni';
    } else {
        statusBanner.textContent = '🏎️ あなたは【逃走者】！逃げ切れ！';
        statusBanner.className = 'status-banner runner';
    }
}

let announceTimeout;
function showAnnouncement(text) {
    announcement.textContent = text;
    announcement.classList.remove('hidden');
    clearTimeout(announceTimeout);
    announceTimeout = setTimeout(() => {
        announcement.classList.add('hidden');
    }, 3000);
}

function updateScoreboard() {
    const sorted = Object.values(playersData).sort((a, b) => b.score - a.score);
    playerListEl.innerHTML = sorted.map(p => `
        <li class="${p.isOni ? 'is-oni' : ''}">
            <span>${p.isOni ? '👹' : '🚗'} ${p.name}${p.id === myId ? '(自分)' : ''}</span>
            <span>${p.score}</span>
        </li>
    `).join('');
}

function showResults() {
    resultOverlay.classList.remove('hidden');
    const sorted = Object.values(playersData).sort((a, b) => b.score - a.score);
    finalRankings.innerHTML = sorted.map((p, i) => `
        <div>
            <span><strong>#${i + 1}</strong> ${p.name}</span>
            <span>${p.score} pt</span>
        </div>
    `).join('');
}

// --- PHYSICS & GAME LOOP ---
function updateMyCar(dt) {
    if (!myId || !carMeshes[myId]) return;

    const amIOni = (myId === currentOniId);
    const baseMaxSpeed = amIOni ? 46 : 42;

    const gasPressed = keys.w || keys.ArrowUp || touchInputs.gas;
    const brakePressed = keys.s || keys.ArrowDown || touchInputs.brake;
    const leftPressed = keys.a || keys.ArrowLeft || touchInputs.left;
    const rightPressed = keys.d || keys.ArrowRight || touchInputs.right;
    const boostPressed = keys.Space || touchInputs.boost;
    const driftPressed = keys.Shift || touchInputs.drift;

    const isBoosting = boostPressed && carState.boost > 5 && gasPressed;
    const maxSpeed = isBoosting ? baseMaxSpeed * 1.38 : baseMaxSpeed;

    if (isBoosting) {
        carState.boost = Math.max(0, carState.boost - 35 * dt);
    } else {
        carState.boost = Math.min(100, carState.boost + 18 * dt);
    }
    boostBar.style.width = `${carState.boost}%`;

    const accel = 38;
    const brakeForce = 55;
    const friction = 14;

    if (gasPressed) {
        carState.speed += accel * dt;
    } else if (brakePressed) {
        carState.speed -= brakeForce * dt;
    } else {
        if (carState.speed > 0) carState.speed = Math.max(0, carState.speed - friction * dt);
        if (carState.speed < 0) carState.speed = Math.min(0, carState.speed + friction * dt);
    }

    carState.speed = Math.max(-20, Math.min(maxSpeed, carState.speed));

    const turnMultiplier = driftPressed ? 1.45 : 1.0;
    const turnSpeed = 2.4 * turnMultiplier;
    if (Math.abs(carState.speed) > 0.5) {
        const dir = carState.speed >= 0 ? 1 : -1;
        if (leftPressed) carState.rotY += turnSpeed * dt * dir;
        if (rightPressed) carState.rotY -= turnSpeed * dt * dir;
    }

    let nextX = carState.x + Math.sin(carState.rotY) * carState.speed * dt;
    let nextZ = carState.z + Math.cos(carState.rotY) * carState.speed * dt;

    // Arena Wall Collision
    const bound = ARENA_SIZE - 3.5;
    if (nextX < -bound) { nextX = -bound; carState.speed *= 0.5; }
    if (nextX > bound) { nextX = bound; carState.speed *= 0.5; }
    if (nextZ < -bound) { nextZ = -bound; carState.speed *= 0.5; }
    if (nextZ > bound) { nextZ = bound; carState.speed *= 0.5; }

    // Building Obstacle Collision
    for (const ob of obstacles) {
        if (nextX > ob.minX && nextX < ob.maxX && nextZ > ob.minZ && nextZ < ob.maxZ) {
            const overlapLeft = nextX - ob.minX;
            const overlapRight = ob.maxX - nextX;
            const overlapTop = nextZ - ob.minZ;
            const overlapBottom = ob.maxZ - nextZ;
            const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);

            if (minOverlap === overlapLeft) nextX = ob.minX;
            else if (minOverlap === overlapRight) nextX = ob.maxX;
            else if (minOverlap === overlapTop) nextZ = ob.minZ;
            else if (minOverlap === overlapBottom) nextZ = ob.maxZ;

            carState.speed *= 0.65;
        }
    }

    carState.x = nextX;
    carState.z = nextZ;

    const myMesh = carMeshes[myId];
    myMesh.position.set(carState.x, 0, carState.z);
    myMesh.rotation.y = carState.rotY;

    if (myMesh.userData.beacon.visible) {
        myMesh.userData.beacon.rotation.y += 6 * dt;
    }

    speedValue.textContent = Math.round(Math.abs(carState.speed) * 3.2);

    const camDist = isBoosting ? 11.5 : 10;
    const camHeight = 4.8;
    const targetCamX = carState.x - Math.sin(carState.rotY) * camDist;
    const targetCamZ = carState.z - Math.cos(carState.rotY) * camDist;

    camera.position.lerp(new THREE.Vector3(targetCamX, camHeight, targetCamZ), 10 * dt);
    camera.lookAt(
        carState.x + Math.sin(carState.rotY) * 6,
        1.5,
        carState.z + Math.cos(carState.rotY) * 6
    );

    socket.emit('playerUpdate', {
        x: carState.x,
        y: 0,
        z: carState.z,
        rotY: carState.rotY,
        speed: carState.speed,
        boost: carState.boost
    });
}

function updateRemoteCars(dt) {
    for (const pid in carMeshes) {
        if (pid === myId) continue;
        const pData = playersData[pid];
        const mesh = carMeshes[pid];
        if (!pData || !mesh) continue;

        mesh.position.lerp(new THREE.Vector3(pData.x, 0, pData.z), 12 * dt);
        let diff = pData.rotY - mesh.rotation.y;
        while (diff < -Math.PI) diff += Math.PI * 2;
        while (diff > Math.PI) diff -= Math.PI * 2;
        mesh.rotation.y += diff * 12 * dt;

        if (mesh.userData.beacon.visible) {
            mesh.userData.beacon.rotation.y += 6 * dt;
        }
    }
}

function drawMinimap() {
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    minimapCtx.clearRect(0, 0, w, h);

    const scale = (w / 2) / ARENA_SIZE;
    const cx = w / 2;
    const cy = h / 2;

    minimapCtx.fillStyle = '#475569';
    obstacles.forEach(ob => {
        minimapCtx.fillRect(
            cx + (ob.x - ob.w / 2) * scale,
            cy + (ob.z - ob.d / 2) * scale,
            ob.w * scale,
            ob.d * scale
        );
    });

    for (const pid in playersData) {
        const p = playersData[pid];
        const px = cx + (pid === myId ? carState.x : p.x) * scale;
        const py = cy + (pid === myId ? carState.z : p.z) * scale;

        minimapCtx.beginPath();
        minimapCtx.arc(px, py, pid === myId ? 5 : 4, 0, Math.PI * 2);
        if (pid === currentOniId) {
            minimapCtx.fillStyle = '#ef4444';
        } else if (pid === myId) {
            minimapCtx.fillStyle = '#38bdf8';
        } else {
            minimapCtx.fillStyle = '#10b981';
        }
        minimapCtx.fill();
    }
}

let lastTime = performance.now();
function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    updateMyCar(dt);
    updateRemoteCars(dt);
    drawMinimap();

    renderer.render(scene, camera);
}

animate(performance.now());
