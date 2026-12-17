import * as THREE from 'three';

// ==========================================
// 1. 全域常數與狀態設定
// ==========================================
const TOWN_SIZE = 40;              // 40 x 40 草地小鎮
const HALF_TOWN = TOWN_SIZE / 2;
const PLAYER_RADIUS = 0.55;        // 主角碰撞半徑
const WALK_SPEED = 6.5;            // 主角每秒移動速度（公尺）
const DOOR_OPEN_ANGLE = -Math.PI * 0.52; // 門繞門邊轉開的角度

// 互動狀態機：
// 'exploring' -> 自由探索
// 'opening_door' -> 門正在轉開
// 'entering_shop' -> 主角自動走進電玩店並黑幕淡入
// 'in_game' -> p5.js 遊戲進行中
// 'exiting_shop' -> 從電玩店跑出來、跳躍舉手慶祝並關門
let gameState = 'exploring';

// 鍵盤與手機觸控按鍵狀態
const keys = {
  up: false,
  down: false,
  left: false,
  right: false,
};

// 建築物碰撞清單（存放每棟房子的邊界）
const buildingColliders = [];

// 門與電玩店關鍵座標
let doorPivot = null;
let doorTargetAngle = 0;
let doorCurrentAngle = 0;

// 電玩店門口外與店內的座標
const shopFrontPos = new THREE.Vector3(-9, 0, -2.2);
const shopInsidePos = new THREE.Vector3(-9, 0, -6.2);
const DOOR_INTERACT_RADIUS = 2.4; // 靠近電玩店門口約 2 公尺內可開門

// 主角慶祝動畫計時器
let celebrateTimer = 0;
let clearBannerTimeout = null;

// DOM 元素參考
const container = document.getElementById('scene-container');
const promptEl = document.getElementById('prompt-text');
const clearBannerEl = document.getElementById('clear-banner');
const fadeOverlayEl = document.getElementById('fade-overlay');
const gameIframeEl = document.getElementById('game-iframe');

// 確保每次進入小鎮初始畫面時，黑幕與 iframe 都是關閉的
fadeOverlayEl.classList.remove('active');
gameIframeEl.classList.remove('active');

// ==========================================
// 2. 初始化 Three.js 場景、相機與燈光
// ==========================================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb); // 清朗天空藍
scene.fog = new THREE.Fog(0x87ceeb, 28, 65);  // 遠景薄霧增加立體感

const viewWidth = Math.max(window.innerWidth, 1);
const viewHeight = Math.max(window.innerHeight, 1);

const camera = new THREE.PerspectiveCamera(60, viewWidth / viewHeight, 0.1, 120);
camera.position.set(0, 6.5, 14);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(viewWidth, viewHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// 環境光 + 平行方向光（產生陰影）
const ambientLight = new THREE.AmbientLight(0xffffff, 0.72);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xfff7e6, 1.15);
dirLight.position.set(16, 26, 18);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
dirLight.shadow.camera.near = 2;
dirLight.shadow.camera.far = 75;
const d = 24;
dirLight.shadow.camera.left = -d;
dirLight.shadow.camera.right = d;
dirLight.shadow.camera.top = d;
dirLight.shadow.camera.bottom = -d;
scene.add(dirLight);

// ==========================================
// 3. 建立 40×40 草地、十字道路與 8 棵樹
// ==========================================

// 40×40 草地面
const groundGeo = new THREE.BoxGeometry(TOWN_SIZE, 1, TOWN_SIZE);
const groundMat = new THREE.MeshStandardMaterial({ color: 0x5cb85c, roughness: 0.9 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.position.y = -0.5;
ground.receiveShadow = true;
scene.add(ground);

// 十字道路（南北向 + 東西向柏油路）
const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.85 });
const roadNS = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.04, TOWN_SIZE), roadMat);
roadNS.position.y = 0.02;
roadNS.receiveShadow = true;
scene.add(roadNS);

const roadEW = new THREE.Mesh(new THREE.BoxGeometry(TOWN_SIZE, 0.04, 4.4), roadMat);
roadEW.position.y = 0.02;
roadEW.receiveShadow = true;
scene.add(roadEW);

// 道路中央虛線
const lineMat = new THREE.MeshStandardMaterial({ color: 0xf7e98e, roughness: 0.6 });
for (let pos = -17; pos <= 17; pos += 4.2) {
  if (Math.abs(pos) > 2.6) {
    const dashNS = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.6), lineMat);
    dashNS.position.set(0, 0.025, pos);
    scene.add(dashNS);

    const dashEW = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.18), lineMat);
    dashEW.position.set(pos, 0.025, 0);
    scene.add(dashEW);
  }
}

// 建立一棵樹的函式（圓柱樹幹 + 圓錐/球形樹冠）
function createTree(x, z, scale = 1, useSphereCrown = false) {
  const tree = new THREE.Group();

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25 * scale, 0.35 * scale, 1.6 * scale, 10),
    new THREE.MeshStandardMaterial({ color: 0x7b4b2a, roughness: 0.9 })
  );
  trunk.position.y = 0.8 * scale;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  tree.add(trunk);

  const crownGeo = useSphereCrown
    ? new THREE.SphereGeometry(1.35 * scale, 14, 12)
    : new THREE.ConeGeometry(1.45 * scale, 2.8 * scale, 12);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x2e8b57, roughness: 0.8 });
  const crown = new THREE.Mesh(crownGeo, crownMat);
  crown.position.y = useSphereCrown ? 2.35 * scale : 2.6 * scale;
  crown.castShadow = true;
  crown.receiveShadow = true;
  tree.add(crown);

  tree.position.set(x, 0, z);
  scene.add(tree);
}

// 放置 8 棵樹在草地上
const treePositions = [
  [-16, 6, 1.0, false],
  [-14, 15, 1.15, true],
  [-6, 14, 0.95, false],
  [6, 15, 1.1, true],
  [15, 14, 1.0, false],
  [16, 6, 1.2, true],
  [15, -15, 1.05, false],
  [-16, -15, 1.1, true],
];
treePositions.forEach(([x, z, s, sphere]) => createTree(x, z, s, sphere));

// ==========================================
// 4. 建立 4 棟不同造型的房子（含深紫色「GAME 電玩店」）
// ==========================================

// 產生電玩店招牌的 CanvasTexture（霓虹粉紅字寫「GAME 電玩店」）
function createArcadeSignTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // 深色招牌底板與霓虹邊框
  ctx.fillStyle = '#19082b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#ff2e97';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

  // 霓虹粉紅字體發光效果
  ctx.font = 'bold 88px "Microsoft JhengHei", "PingFang TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff5ec4';
  ctx.shadowBlur = 28;
  ctx.fillStyle = '#ff66c4';
  ctx.fillText('GAME 電玩店', canvas.width / 2, canvas.height / 2 + 4);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// 一般房子建構函式（支援四角錐屋頂或圓形屋頂）
function createNormalHouse({ x, z, width, depth, height, wallColor, roofColor, roofType }) {
  const house = new THREE.Group();

  // 房子主體方塊
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.75 })
  );
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  house.add(body);

  // 屋頂：四角錐或圓形屋頂
  const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.7 });
  if (roofType === 'pyramid') {
    const roofHeight = Math.min(width, depth) * 0.55;
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(width, depth) * 0.74, roofHeight, 4),
      roofMat
    );
    roof.position.y = height + roofHeight / 2;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    house.add(roof);
  } else {
    const radius = Math.min(width, depth) * 0.55;
    const roof = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      roofMat
    );
    roof.position.y = height - 0.05;
    roof.castShadow = true;
    house.add(roof);
  }

  // 裝飾用小門
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 2.0, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x5c3a21 })
  );
  door.position.set(0, 1.0, depth / 2 + 0.06);
  house.add(door);

  house.position.set(x, 0, z);
  scene.add(house);

  // 加入碰撞體清單
  buildingColliders.push({
    minX: x - width / 2,
    maxX: x + width / 2,
    minZ: z - depth / 2,
    maxZ: z + depth / 2,
  });
}

// 建立深紫色大房子「GAME 電玩店」
function createArcadeShop(x, z) {
  const width = 7.6;
  const depth = 6.8;
  const height = 4.2;

  const shop = new THREE.Group();
  shop.position.set(x, 0, z);

  const purpleWallMat = new THREE.MeshStandardMaterial({ color: 0x3b125e, roughness: 0.65 });
  const neonTrimMat = new THREE.MeshStandardMaterial({
    color: 0xff2e97,
    emissive: 0x880e4f,
    roughness: 0.4,
  });

  const wallThickness = 0.45;
  const doorWidth = 2.0;
  const doorHeight = 2.5;

  // 左牆
  const leftWall = new THREE.Mesh(
    new THREE.BoxGeometry(wallThickness, height, depth),
    purpleWallMat
  );
  leftWall.position.set(-width / 2 + wallThickness / 2, height / 2, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  shop.add(leftWall);

  // 右牆
  const rightWall = new THREE.Mesh(
    new THREE.BoxGeometry(wallThickness, height, depth),
    purpleWallMat
  );
  rightWall.position.set(width / 2 - wallThickness / 2, height / 2, 0);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  shop.add(rightWall);

  // 後牆
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, wallThickness),
    purpleWallMat
  );
  backWall.position.set(0, height / 2, -depth / 2 + wallThickness / 2);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  shop.add(backWall);

  // 前牆左側、右側與門上方牆面
  const sideFrontWidth = (width - doorWidth) / 2;
  const frontLeft = new THREE.Mesh(
    new THREE.BoxGeometry(sideFrontWidth, height, wallThickness),
    purpleWallMat
  );
  frontLeft.position.set(-doorWidth / 2 - sideFrontWidth / 2, height / 2, depth / 2 - wallThickness / 2);
  frontLeft.castShadow = true;
  shop.add(frontLeft);

  const frontRight = new THREE.Mesh(
    new THREE.BoxGeometry(sideFrontWidth, height, wallThickness),
    purpleWallMat
  );
  frontRight.position.set(doorWidth / 2 + sideFrontWidth / 2, height / 2, depth / 2 - wallThickness / 2);
  frontRight.castShadow = true;
  shop.add(frontRight);

  const lintelHeight = height - doorHeight;
  const frontTop = new THREE.Mesh(
    new THREE.BoxGeometry(doorWidth, lintelHeight, wallThickness),
    purpleWallMat
  );
  frontTop.position.set(0, doorHeight + lintelHeight / 2, depth / 2 - wallThickness / 2);
  frontTop.castShadow = true;
  shop.add(frontTop);

  // 店內地板
  const shopFloor = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.2, 0.08, depth - 0.2),
    new THREE.MeshStandardMaterial({ color: 0x241238, roughness: 0.7 })
  );
  shopFloor.position.set(0, 0.04, 0);
  shopFloor.receiveShadow = true;
  shop.add(shopFloor);

  // 四角錐屋頂
  const roofHeight = 2.4;
  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(5.6, roofHeight, 4),
    new THREE.MeshStandardMaterial({ color: 0x26093d, roughness: 0.6 })
  );
  roof.position.y = height + roofHeight / 2;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  shop.add(roof);

  // 屋頂招牌：CanvasTexture 霓虹粉紅字「GAME 電玩店」
  const signTexture = createArcadeSignTexture();
  const signMesh = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 1.55, 0.35),
    [
      neonTrimMat,
      neonTrimMat,
      neonTrimMat,
      neonTrimMat,
      new THREE.MeshBasicMaterial({ map: signTexture }),
      neonTrimMat,
    ]
  );
  signMesh.position.set(0, height + 1.15, depth / 2 + 0.15);
  shop.add(signMesh);

  // 門軸設在門框左邊緣，讓門可以真實繞著門邊轉開
  doorPivot = new THREE.Group();
  doorPivot.position.set(-doorWidth / 2, 0, depth / 2 - wallThickness / 2);

  const doorPanel = new THREE.Mesh(
    new THREE.BoxGeometry(doorWidth - 0.12, doorHeight - 0.08, 0.16),
    new THREE.MeshStandardMaterial({
      color: 0xff2e97,
      metalness: 0.2,
      roughness: 0.35,
    })
  );
  doorPanel.position.set((doorWidth - 0.12) / 2, doorHeight / 2, 0);
  doorPanel.castShadow = true;
  doorPivot.add(doorPanel);

  shop.add(doorPivot);
  scene.add(shop);

  // 更新門口外與店內座標
  shopFrontPos.set(x, 0, z + depth / 2 + 1.1);
  shopInsidePos.set(x, 0, z + depth / 2 - 2.2);

  // 註冊電玩店牆壁碰撞體
  buildingColliders.push(
    {
      minX: x - width / 2,
      maxX: x - width / 2 + wallThickness,
      minZ: z - depth / 2,
      maxZ: z + depth / 2,
    },
    {
      minX: x + width / 2 - wallThickness,
      maxX: x + width / 2,
      minZ: z - depth / 2,
      maxZ: z + depth / 2,
    },
    {
      minX: x - width / 2,
      maxX: x + width / 2,
      minZ: z - depth / 2,
      maxZ: z - depth / 2 + wallThickness,
    },
    {
      minX: x - width / 2,
      maxX: x - doorWidth / 2,
      minZ: z + depth / 2 - wallThickness,
      maxZ: z + depth / 2,
    },
    {
      minX: x + doorWidth / 2,
      maxX: x + width / 2,
      minZ: z + depth / 2 - wallThickness,
      maxZ: z + depth / 2,
    }
  );
}

// 1. 電玩店（深紫色大房子 + 霓虹粉紅招牌）
createArcadeShop(-9, -6.5);

// 2. 右上房子（暖橘色牆 + 圓形屋頂）
createNormalHouse({
  x: 10,
  z: -8,
  width: 5.4,
  depth: 5.0,
  height: 3.2,
  wallColor: 0xf4a261,
  roofColor: 0xe76f51,
  roofType: 'dome',
});

// 3. 左下房子（天空藍牆 + 四角錐屋頂）
createNormalHouse({
  x: -10,
  z: 9,
  width: 5.2,
  depth: 4.8,
  height: 3.0,
  wallColor: 0x90e0ef,
  roofColor: 0x0077b6,
  roofType: 'pyramid',
});

// 4. 右下房子（鵝黃色牆 + 圓形屋頂）
createNormalHouse({
  x: 10,
  z: 9,
  width: 5.6,
  depth: 5.2,
  height: 3.1,
  wallColor: 0xffe066,
  roofColor: 0x2b9348,
  roofType: 'dome',
});

// ==========================================
// 5. 建立主角（方塊身體、球形頭、圓柱手腳、紅帽 + 小倉鼠）
// ==========================================
const playerGroup = new THREE.Group();
playerGroup.position.set(0, 0, 5.5);
scene.add(playerGroup);

const avatarBodyGroup = new THREE.Group();
playerGroup.add(avatarBodyGroup);

// 方塊身體
const torso = new THREE.Mesh(
  new THREE.BoxGeometry(0.85, 1.05, 0.5),
  new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.6 })
);
torso.position.y = 1.25;
torso.castShadow = true;
avatarBodyGroup.add(torso);

// 球形頭部群組（含紅色帽子）
const headGroup = new THREE.Group();
headGroup.position.set(0, 2.15, 0);
avatarBodyGroup.add(headGroup);

const head = new THREE.Mesh(
  new THREE.SphereGeometry(0.42, 18, 16),
  new THREE.MeshStandardMaterial({ color: 0xffdbac, roughness: 0.65 })
);
head.castShadow = true;
headGroup.add(head);

// 紅色帽子
const hatBrim = new THREE.Mesh(
  new THREE.CylinderGeometry(0.48, 0.48, 0.08, 18),
  new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 })
);
hatBrim.position.y = 0.24;
hatBrim.castShadow = true;
headGroup.add(hatBrim);

const hatTop = new THREE.Mesh(
  new THREE.SphereGeometry(0.38, 18, 14, 0, Math.PI * 2, 0, Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 })
);
hatTop.position.y = 0.24;
hatTop.castShadow = true;
headGroup.add(hatTop);

// 左右手臂與左右腿（圓柱體）
function createLimb(radius, length, color) {
  const pivot = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, length, 12),
    new THREE.MeshStandardMaterial({ color, roughness: 0.7 })
  );
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  pivot.add(mesh);
  return pivot;
}

const leftArm = createLimb(0.13, 0.78, 0xffdbac);
leftArm.position.set(-0.56, 1.72, 0);
avatarBodyGroup.add(leftArm);

const rightArm = createLimb(0.13, 0.78, 0xffdbac);
rightArm.position.set(0.56, 1.72, 0);
avatarBodyGroup.add(rightArm);

const leftLeg = createLimb(0.15, 0.75, 0x1e293b);
leftLeg.position.set(-0.22, 0.75, 0);
avatarBodyGroup.add(leftLeg);

const rightLeg = createLimb(0.15, 0.75, 0x1e293b);
rightLeg.position.set(0.22, 0.75, 0);
avatarBodyGroup.add(rightLeg);

// 小倉鼠夥伴（跟著主角一起移動）
const hamsterGroup = new THREE.Group();
hamsterGroup.position.set(0.95, 0, 0.4);
scene.add(hamsterGroup);

const hamsterBody = new THREE.Mesh(
  new THREE.SphereGeometry(0.24, 14, 12),
  new THREE.MeshStandardMaterial({ color: 0xf5cba7, roughness: 0.75 })
);
hamsterBody.scale.set(1.15, 0.9, 0.95);
hamsterBody.position.y = 0.22;
hamsterBody.castShadow = true;
hamsterGroup.add(hamsterBody);

const hamsterEarL = new THREE.Mesh(
  new THREE.SphereGeometry(0.08, 10, 8),
  new THREE.MeshStandardMaterial({ color: 0xf8bbd0 })
);
hamsterEarL.position.set(0.12, 0.42, -0.1);
hamsterGroup.add(hamsterEarL);

const hamsterEarR = hamsterEarL.clone();
hamsterEarR.position.z = 0.1;
hamsterGroup.add(hamsterEarR);

// ==========================================
// 6. 碰撞偵測與互動流程控制
// ==========================================

// 檢查指定座標 (nx, nz) 是否撞到房子或超出草地邊界
function canMoveTo(nx, nz) {
  const limit = HALF_TOWN - PLAYER_RADIUS - 0.2;
  if (nx < -limit || nx > limit || nz < -limit || nz > limit) {
    return false;
  }

  for (const box of buildingColliders) {
    const closestX = Math.max(box.minX, Math.min(nx, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(nz, box.maxZ));
    const dx = nx - closestX;
    const dz = nz - closestZ;
    if (dx * dx + dz * dz < PLAYER_RADIUS * PLAYER_RADIUS) {
      return false;
    }
  }
  return true;
}

// 顯示或隱藏提示文字
function setPrompt(text) {
  if (text) {
    promptEl.textContent = text;
    promptEl.classList.add('visible');
  } else {
    promptEl.classList.remove('visible');
  }
}

// 判斷主角是否在電玩店門口可互動範圍內
function isNearShopDoor() {
  const distToFront = playerGroup.position.distanceTo(shopFrontPos);
  const distToDoor = Math.hypot(
    playerGroup.position.x - shopFrontPos.x,
    playerGroup.position.z - (shopFrontPos.z - 0.8)
  );
  return distToFront <= DOOR_INTERACT_RADIUS || distToDoor <= DOOR_INTERACT_RADIUS;
}

// 按下 E 鍵：開門 -> 主角走進店裡 -> 黑幕 -> 載入 p5.js 遊戲
function triggerOpenDoorAndEnter() {
  if (gameState !== 'exploring') return;
  if (!isNearShopDoor()) return;

  gameState = 'opening_door';
  setPrompt('');
  doorTargetAngle = DOOR_OPEN_ANGLE;

  setTimeout(() => {
    if (gameState !== 'opening_door') return;
    gameState = 'entering_shop';
    fadeOverlayEl.classList.add('active');
  }, 380);
}

// 正式啟動 game/index.html 全螢幕 iframe
function launchArcadeGame() {
  if (gameState === 'in_game') return;
  gameState = 'in_game';
  gameIframeEl.src = 'game/index.html';
  gameIframeEl.classList.add('active');

  gameIframeEl.onload = () => {
    try {
      gameIframeEl.contentWindow.focus();
    } catch (_) {
      // 忽略同源或聚焦限制例外
    }
  };
}

// 收到遊戲通關訊息：{ type: "game-cleared", score }
window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'game-cleared') return;

  const score = typeof data.score === 'number' ? data.score : 0;

  // 關閉遊戲 iframe 並淡出黑幕
  gameIframeEl.classList.remove('active');
  gameIframeEl.src = 'about:blank';
  fadeOverlayEl.classList.remove('active');

  // 將主角放回店內門口後方，門保持打開以便跑出來
  playerGroup.position.copy(shopInsidePos);
  playerGroup.rotation.y = 0;
  doorCurrentAngle = DOOR_OPEN_ANGLE;
  doorTargetAngle = DOOR_OPEN_ANGLE;

  // 顯示上方通關橫幅「闖關完成！得分 n / 3」
  clearBannerEl.textContent = `闖關完成！得分 ${score} / 3`;
  clearBannerEl.classList.add('show');
  if (clearBannerTimeout) clearTimeout(clearBannerTimeout);
  clearBannerTimeout = setTimeout(() => {
    clearBannerEl.classList.remove('show');
  }, 4500);

  // 進入跑出電玩店、跳一下舉起雙手慶祝的狀態
  celebrateTimer = 0;
  gameState = 'exiting_shop';
});

// ==========================================
// 7. 鍵盤與手機按鈕事件監聽
// ==========================================
window.addEventListener('keydown', (e) => {
  if (gameState === 'in_game') return;

  switch (e.code) {
    case 'ArrowUp':
    case 'KeyW':
      keys.up = true;
      break;
    case 'ArrowDown':
    case 'KeyS':
      keys.down = true;
      break;
    case 'ArrowLeft':
    case 'KeyA':
      keys.left = true;
      break;
    case 'ArrowRight':
    case 'KeyD':
      keys.right = true;
      break;
    case 'KeyE':
      triggerOpenDoorAndEnter();
      break;
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'ArrowUp':
    case 'KeyW':
      keys.up = false;
      break;
    case 'ArrowDown':
    case 'KeyS':
      keys.down = false;
      break;
    case 'ArrowLeft':
    case 'KeyA':
      keys.left = false;
      break;
    case 'ArrowRight':
    case 'KeyD':
      keys.right = false;
      break;
  }
});

// 綁定手機方向鍵與圓形 E 按鈕
function bindHoldButton(btnId, keyName) {
  const btn = document.getElementById(btnId);
  if (!btn) return;

  const press = (e) => {
    e.preventDefault();
    keys[keyName] = true;
    btn.classList.add('pressed');
  };
  const release = (e) => {
    e.preventDefault();
    keys[keyName] = false;
    btn.classList.remove('pressed');
  };

  btn.addEventListener('pointerdown', press);
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('pointerleave', release);
}

bindHoldButton('btn-up', 'up');
bindHoldButton('btn-down', 'down');
bindHoldButton('btn-left', 'left');
bindHoldButton('btn-right', 'right');

const btnE = document.getElementById('btn-e');
if (btnE) {
  btnE.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btnE.classList.add('pressed');
    triggerOpenDoorAndEnter();
  });
  btnE.addEventListener('pointerup', () => btnE.classList.remove('pressed'));
  btnE.addEventListener('pointercancel', () => btnE.classList.remove('pressed'));
}

// ==========================================
// 8. 動畫迴圈：移動、手腳擺動、相機跟隨與狀態更新
// ==========================================
const clock = new THREE.Clock();
let walkCycle = 0;

function animateLimbs(swingAmount, raiseHands = false) {
  if (raiseHands) {
    leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, Math.PI, 0.25);
    rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, Math.PI, 0.25);
    leftLeg.rotation.x = THREE.MathUtils.lerp(leftLeg.rotation.x, 0, 0.2);
    rightLeg.rotation.x = THREE.MathUtils.lerp(rightLeg.rotation.x, 0, 0.2);
    return;
  }

  leftArm.rotation.x = Math.sin(walkCycle) * swingAmount;
  rightArm.rotation.x = -Math.sin(walkCycle) * swingAmount;
  leftLeg.rotation.x = -Math.sin(walkCycle) * swingAmount;
  rightLeg.rotation.x = Math.sin(walkCycle) * swingAmount;
}

function updateHamster(dt, elapsed) {
  const desiredOffset = new THREE.Vector3(0.95, 0, 0.55).applyAxisAngle(
    new THREE.Vector3(0, 1, 0),
    playerGroup.rotation.y
  );
  const targetPos = playerGroup.position.clone().add(desiredOffset);

  hamsterGroup.position.x = THREE.MathUtils.lerp(hamsterGroup.position.x, targetPos.x, Math.min(1, dt * 8));
  hamsterGroup.position.z = THREE.MathUtils.lerp(hamsterGroup.position.z, targetPos.z, Math.min(1, dt * 8));
  hamsterGroup.position.y = Math.abs(Math.sin(elapsed * 9)) * 0.12;
  hamsterGroup.lookAt(
    playerGroup.position.x + Math.sin(playerGroup.rotation.y),
    0,
    playerGroup.position.z + Math.cos(playerGroup.rotation.y)
  );
}

function updateCamera(dt) {
  const backOffset = new THREE.Vector3(0, 6.2, 9.5).applyAxisAngle(
    new THREE.Vector3(0, 1, 0),
    playerGroup.rotation.y * 0.35
  );
  const desiredCamPos = playerGroup.position.clone().add(backOffset);

  desiredCamPos.x = THREE.MathUtils.clamp(desiredCamPos.x, -22, 22);
  desiredCamPos.z = THREE.MathUtils.clamp(desiredCamPos.z, -22, 24);

  camera.position.lerp(desiredCamPos, Math.min(1, dt * 6));
  camera.lookAt(playerGroup.position.x, 1.4, playerGroup.position.z - 1.2);
}

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.getElapsedTime();

  if (doorPivot) {
    doorCurrentAngle = THREE.MathUtils.lerp(doorCurrentAngle, doorTargetAngle, Math.min(1, dt * 8));
    doorPivot.rotation.y = doorCurrentAngle;
  }

  if (gameState === 'exploring') {
    let moveX = 0;
    let moveZ = 0;
    if (keys.up) moveZ -= 1;
    if (keys.down) moveZ += 1;
    if (keys.left) moveX -= 1;
    if (keys.right) moveX += 1;

    const isMoving = moveX !== 0 || moveZ !== 0;

    if (isMoving) {
      const len = Math.hypot(moveX, moveZ);
      moveX /= len;
      moveZ /= len;

      const targetYaw = Math.atan2(moveX, moveZ);
      let diff = targetYaw - playerGroup.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      playerGroup.rotation.y += diff * Math.min(1, dt * 14);

      const stepX = moveX * WALK_SPEED * dt;
      const stepZ = moveZ * WALK_SPEED * dt;

      if (canMoveTo(playerGroup.position.x + stepX, playerGroup.position.z)) {
        playerGroup.position.x += stepX;
      }
      if (canMoveTo(playerGroup.position.x, playerGroup.position.z + stepZ)) {
        playerGroup.position.z += stepZ;
      }

      walkCycle += dt * 12;
      avatarBodyGroup.position.y = Math.abs(Math.sin(walkCycle)) * 0.06;
      animateLimbs(0.75, false);
    } else {
      avatarBodyGroup.position.y = THREE.MathUtils.lerp(avatarBodyGroup.position.y, 0, 0.2);
      walkCycle = 0;
      animateLimbs(0, false);
    }

    if (isNearShopDoor()) {
      setPrompt('按 E 開門');
    } else {
      setPrompt('');
    }
  } else if (gameState === 'entering_shop') {
    const toInside = shopInsidePos.clone().sub(playerGroup.position);
    toInside.y = 0;
    const dist = toInside.length();

    if (dist > 0.15) {
      toInside.normalize();
      playerGroup.rotation.y = Math.atan2(toInside.x, toInside.z);
      playerGroup.position.addScaledVector(toInside, Math.min(dist, WALK_SPEED * 0.85 * dt));
      walkCycle += dt * 11;
      animateLimbs(0.7, false);
    }

    if (fadeOverlayEl.classList.contains('active') && parseFloat(getComputedStyle(fadeOverlayEl).opacity) > 0.85) {
      launchArcadeGame();
    }
  } else if (gameState === 'exiting_shop') {
    celebrateTimer += dt;

    if (celebrateTimer < 0.75) {
      playerGroup.position.z += WALK_SPEED * 1.15 * dt;
      walkCycle += dt * 15;
      animateLimbs(0.85, false);
    } else if (celebrateTimer < 1.65) {
      const jumpProgress = (celebrateTimer - 0.75) / 0.9;
      avatarBodyGroup.position.y = Math.sin(jumpProgress * Math.PI) * 1.15;
      animateLimbs(0, true);
    } else {
      avatarBodyGroup.position.y = THREE.MathUtils.lerp(avatarBodyGroup.position.y, 0, 0.25);
      animateLimbs(0, false);
      doorTargetAngle = 0;
      gameState = 'exploring';
    }
  }

  updateHamster(dt, elapsed);
  updateCamera(dt);
  renderer.render(scene, camera);
}

// 視窗大小改變時更新相機與渲染器尺寸
window.addEventListener('resize', () => {
  const w = Math.max(window.innerWidth, 1);
  const h = Math.max(window.innerHeight, 1);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

animate();