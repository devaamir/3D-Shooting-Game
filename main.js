import * as THREE from "three";
import * as CANNON from "cannon";
import { PointerLockControls } from "three/examples/jsm/controls/PointerLockControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

// Animation retargeting function
function retargetAnimation(sourceClip, targetCharacter) {
  console.log("Retargeting animation:", sourceClip.name);

  const targetSkeleton = targetCharacter.children.find(
    (child) => child.isSkinnedMesh
  )?.skeleton;

  console.log("Target skeleton found:", !!targetSkeleton);

  if (!targetSkeleton) {
    console.log("No skeleton found in character");
    return null;
  }

  console.log("Target skeleton bones:", targetSkeleton.bones.length);
  console.log("Source animation tracks:", sourceClip.tracks.length);

  const retargetedTracks = [];

  sourceClip.tracks.forEach((track) => {
    const boneName = track.name.split(".")[0];
    console.log("Looking for bone:", boneName);

    const targetBone =
      targetSkeleton.getBoneByName(boneName) ||
      targetSkeleton.bones.find((bone) =>
        bone.name.toLowerCase().includes(boneName.toLowerCase())
      );

    if (targetBone) {
      console.log("Found matching bone:", targetBone.name);
      const newTrack = track.clone();
      newTrack.name = targetBone.name + track.name.substring(boneName.length);
      retargetedTracks.push(newTrack);
    } else {
      console.log("No matching bone found for:", boneName);
    }
  });

  console.log("Retargeted tracks:", retargetedTracks.length);

  return retargetedTracks.length > 0
    ? new THREE.AnimationClip(
        sourceClip.name + "_retargeted",
        sourceClip.duration,
        retargetedTracks
      )
    : null;
}

// Physics world
const world = new CANNON.World();
world.gravity.set(0, -30, 0);
world.broadphase = new CANNON.NaiveBroadphase();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb); // Sky blue background
const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

// Create crosshair
const crosshair = document.createElement("div");
crosshair.style.position = "absolute";
crosshair.style.top = "50%";
crosshair.style.left = "50%";
crosshair.style.width = "20px";
crosshair.style.height = "20px";
crosshair.style.transform = "translate(-50%, -50%)";
crosshair.style.pointerEvents = "none";
crosshair.style.zIndex = "1000";
crosshair.innerHTML = `
  <div style="position: absolute; top: 50%; left: 0; right: 0; height: 2px; background: white; transform: translateY(-50%);"></div>
  <div style="position: absolute; left: 50%; top: 0; bottom: 0; width: 2px; background: white; transform: translateX(-50%);"></div>
`;
document.body.appendChild(crosshair);

// Load character and gun models
const loader = new GLTFLoader();
const fbxLoader = new FBXLoader();
let character, shootingCharacter, gun;
let mixer, shootingMixer; // Animation mixers
let animations = {}; // Store all animations
let isShowingShootingCharacter = false;
let currentAnimation = null; // Track current playing animation

// Create fallback character (capsule shape)
function createFallbackCharacter() {
  const characterGroup = new THREE.Group();

  // Body (capsule)
  const bodyGeometry = new THREE.CapsuleGeometry(0.3, 1.2, 4, 8);
  const bodyMaterial = new THREE.MeshLambertMaterial({ color: 0x4169e1 });
  const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
  body.castShadow = true;
  characterGroup.add(body);

  // Head
  const headGeometry = new THREE.SphereGeometry(0.2, 8, 8);
  const headMaterial = new THREE.MeshLambertMaterial({ color: 0xffdbac });
  const head = new THREE.Mesh(headGeometry, headMaterial);
  head.position.y = 0.8;
  head.castShadow = true;
  characterGroup.add(head);

  return characterGroup;
}

// Create fallback gun
function createFallbackGun() {
  const gunGroup = new THREE.Group();

  // Gun barrel
  const barrelGeometry = new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8);
  const barrelMaterial = new THREE.MeshLambertMaterial({ color: 0x333333 });
  const barrel = new THREE.Mesh(barrelGeometry, barrelMaterial);
  barrel.rotation.z = Math.PI / 2;
  barrel.position.x = 0.15;
  gunGroup.add(barrel);

  // Gun handle
  const handleGeometry = new THREE.BoxGeometry(0.05, 0.15, 0.03);
  const handle = new THREE.Mesh(handleGeometry, barrelMaterial);
  handle.position.y = -0.075;
  gunGroup.add(handle);

  return gunGroup;
}

// Create placeholder cube for physics (invisible)
const geometry = new THREE.BoxGeometry();
const material = new THREE.MeshLambertMaterial({
  color: 0x00ff00,
  transparent: true,
  opacity: 0, // Make invisible
});
const cube = new THREE.Mesh(geometry, material);
cube.position.y = 5;
scene.add(cube);

// Try to load GLTF models, use fallbacks if they fail
loader.load(
  "./assets/models/character.glb", // Load character model
  (gltf) => {
    character = gltf.scene;
    character.scale.set(0.8, 0.8, 0.8); // Adjust scale as needed
    character.position.copy(cube.position);
    character.position.y -= 0.5; // Adjust to ground level
    character.castShadow = true;
    character.receiveShadow = true;
    scene.add(character);

    console.log("Character GLTF loaded");

    // Setup animations if available
    if (gltf.animations && gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(character);
      console.log("=== CHARACTER ANIMATIONS ===");
      console.log("Found", gltf.animations.length, "animations in GLTF file:");

      // Store all animations
      gltf.animations.forEach((clip, index) => {
        const name = clip.name.toLowerCase();
        animations[name] = mixer.clipAction(clip);
        console.log(`${index + 1}. "${clip.name}" (used as: "${name}")`);
      });

      console.log("=== ALL AVAILABLE ANIMATIONS ===");
      console.log("Animation names you can use:", Object.keys(animations));
      console.log("================================");

      // Load shooting character (FBX)
      fbxLoader.load(
        "./assets/models/shooting.fbx",
        (fbx) => {
          shootingCharacter = fbx;
          shootingCharacter.scale.set(0.8, 0.8, 0.8);
          shootingCharacter.position.copy(character.position);
          shootingCharacter.castShadow = true;
          shootingCharacter.receiveShadow = true;
          shootingCharacter.visible = false; // Hide initially
          scene.add(shootingCharacter);

          if (fbx.animations && fbx.animations.length > 0) {
            shootingMixer = new THREE.AnimationMixer(shootingCharacter);
            // Store the shooting action for later use
            window.shootingAction = shootingMixer.clipAction(fbx.animations[0]);
            window.shootingAction.setLoop(THREE.LoopOnce);
            window.shootingAction.clampWhenFinished = true;
            console.log("Shooting character loaded");
          }
        },
        undefined,
        (error) => {
          console.error("Error loading shooting character:", error);
        }
      );

      // Start with first animation
      const firstAnim = Object.values(animations)[0];
      if (firstAnim) {
        firstAnim.play();
      }
    }

    console.log("Character GLTF loaded successfully");
  },
  (progress) => {
    console.log("Character loading progress:", progress);
  },
  (error) => {
    console.error("Error loading character FBX, using fallback:", error);
    character = createFallbackCharacter();
    character.position.copy(cube.position);
    scene.add(character);
    console.log("Fallback character created");
  }
);

loader.load(
  "./assets/models/gun.glb", // Load character model
  (gltf) => {
    gun = gltf.scene;
    gun.scale.set(0.1, 0.1, 0.1); // Smaller gun size
    gun.castShadow = true;
    scene.add(gun);
    console.log("Gun GLTF loaded successfully");
  },
  (progress) => {
    console.log("Gun loading progress:", progress);
  },
  (error) => {
    console.error("Error loading gun GLTF, using fallback:", error);
    gun = createFallbackGun();
    scene.add(gun);
    console.log("Fallback gun created");
  }
);

// Physics body for cube
const cubeShape = new CANNON.Box(new CANNON.Vec3(0.5, 0.5, 0.5));
const cubeBody = new CANNON.Body({ mass: 1 });
cubeBody.addShape(cubeShape);
cubeBody.position.set(0, 5, 0);
cubeBody.material = new CANNON.Material();
cubeBody.material.friction = 0.4;
cubeBody.material.restitution = 0.3;
cubeBody.fixedRotation = true; // Prevent rotation
world.add(cubeBody);

// Add sunlight
const sunlight = new THREE.DirectionalLight(0xffffff, 0.8);
sunlight.position.set(10, 20, 5);
sunlight.castShadow = true;
sunlight.shadow.mapSize.width = 2048;
sunlight.shadow.mapSize.height = 2048;
sunlight.shadow.camera.near = 0.5;
sunlight.shadow.camera.far = 50;
sunlight.shadow.camera.left = -20;
sunlight.shadow.camera.right = 20;
sunlight.shadow.camera.top = 100;
sunlight.shadow.camera.bottom = -20;
scene.add(sunlight);

// Add ambient light
const ambientLight = new THREE.AmbientLight(0x404040, 0.6);
scene.add(ambientLight);

// Add ground plane
const planeGeometry = new THREE.PlaneGeometry(100, 100);
const planeMaterial = new THREE.MeshLambertMaterial({ color: 0x228b22 });
const plane = new THREE.Mesh(planeGeometry, planeMaterial);
plane.rotation.x = -Math.PI / 2;
plane.receiveShadow = true;
scene.add(plane);

// Physics body for ground
const groundShape = new CANNON.Plane();
const groundBody = new CANNON.Body({ mass: 0 });
groundBody.addShape(groundShape);
groundBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
world.add(groundBody);

// Add destructible brick walls
const bricks = [];
const brickSize = { width: 0.4, height: 0.4, depth: 0.8 };

function createBrickWall(startX, startY, startZ, rows, cols) {
  const wallBricks = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      // Create brick visual
      const brickGeometry = new THREE.BoxGeometry(
        brickSize.width,
        brickSize.height,
        brickSize.depth
      );
      const brickMaterial = new THREE.MeshLambertMaterial({
        color: row % 2 === col % 2 ? 0x8b4513 : 0xa0522d, // Alternating brick colors
      });
      const brick = new THREE.Mesh(brickGeometry, brickMaterial);

      // Position brick to form solid wall
      brick.position.set(
        startX,
        startY + row * brickSize.height,
        startZ + (col - cols / 2) * brickSize.width
      );
      brick.castShadow = true;
      scene.add(brick);

      // Create physics body for brick
      const brickShape = new CANNON.Box(
        new CANNON.Vec3(
          brickSize.depth / 2,
          brickSize.height / 2,
          brickSize.width / 2
        )
      );
      const brickBody = new CANNON.Body({
        mass: 0,
        type: CANNON.Body.KINEMATIC,
      });
      brickBody.addShape(brickShape);
      brickBody.position.set(
        startX,
        startY + row * brickSize.height,
        startZ + (col - cols / 2) * brickSize.width
      );
      brickBody.material = new CANNON.Material();
      brickBody.material.friction = 0.4;
      brickBody.material.restitution = 0.3;
      world.addBody(brickBody);

      // Store brick data
      const brickData = {
        mesh: brick,
        body: brickBody,
        hitCount: 0,
        destroyed: false,
        row: row,
        col: col,
        wallId: startX > 0 ? "wall1" : "wall2", // Identify which wall
      };

      bricks.push(brickData);
      wallBricks.push(brickData);
    }
  }

  return wallBricks;
}

// Create brick walls
createBrickWall(5, 0.25, 0, 3, 10);
createBrickWall(-5, 0.25, 0, 3, 10);

function checkUnsupportedBricks(destroyedBrick) {
  console.log(
    "Checking unsupported bricks for destroyed brick at row",
    destroyedBrick.row,
    "col",
    destroyedBrick.col
  );

  // Find ALL bricks above the destroyed one in the same column
  const bricksAbove = bricks.filter(
    (b) =>
      !b.destroyed &&
      b.wallId === destroyedBrick.wallId &&
      b.col === destroyedBrick.col &&
      b.row > destroyedBrick.row
  );

  console.log("Found", bricksAbove.length, "bricks above to make fall");

  // Make ALL unsupported bricks fall
  bricksAbove.forEach((brick) => {
    console.log("Making brick fall at row", brick.row, "col", brick.col);

    // Change body type to dynamic and add mass
    brick.body.type = CANNON.Body.DYNAMIC;
    brick.body.mass = 1;
    brick.body.updateMassProperties();
    brick.body.wakeUp();

    // Update brick data
    brick.falling = true;

    console.log(`Brick at row ${brick.row}, col ${brick.col} is now falling!`);
  });
}

camera.position.set(0, 1.6, 0); // Eye level height

// FPS Controls
const controls = new PointerLockControls(camera, document.body);

// Head bobbing variables
let bobTime = 0;
let isMoving = false;

// Sprint mechanics
let keyHoldTime = 0;
let isSprinting = false;

// TPP camera rotation
let cameraAngleX = 0;
let cameraAngleY = 0;

// Shooting mechanics
const raycaster = new THREE.Raycaster();
const bullets = [];

// Click to enable controls
document.addEventListener("click", () => {
  if (document.pointerLockElement) {
    shoot();
  } else {
    controls.lock();
  }
});

// Add mouse movement for TPP camera rotation
document.addEventListener("mousemove", (event) => {
  if (document.pointerLockElement) {
    cameraAngleX -= event.movementY * 0.002;
    cameraAngleY -= event.movementX * 0.002;

    // Limit vertical rotation
    cameraAngleX = Math.max(-Math.PI / 3, Math.min(Math.PI / 3, cameraAngleX));
  }
});

function shoot() {
  console.log("Shooting bullet!");

  // Switch to shooting character
  if (shootingCharacter && shootingMixer && window.shootingAction) {
    character.visible = false;
    shootingCharacter.visible = true;
    shootingCharacter.position.copy(character.position);
    shootingCharacter.rotation.copy(character.rotation);

    // Play shooting animation
    window.shootingAction.reset();
    window.shootingAction.play();

    isShowingShootingCharacter = true;

    // Switch back after animation
    setTimeout(() => {
      character.visible = true;
      shootingCharacter.visible = false;
      isShowingShootingCharacter = false;
    }, 1000); // 1 second

    console.log("Switched to shooting character and playing animation");
  }

  // Create bullet
  const bulletGeometry = new THREE.SphereGeometry(0.2, 8, 8);
  const bulletMaterial = new THREE.MeshBasicMaterial({
    color: 0xff0000,
  });
  const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);

  // Position bullet at camera position
  bullet.position.copy(camera.position);

  // Get shooting direction from camera
  const direction = new THREE.Vector3();
  camera.getWorldDirection(direction);

  bullet.userData = {
    velocity: direction.clone().multiplyScalar(100),
    life: 3.0,
    hasHit: false,
  };

  scene.add(bullet);
  bullets.push(bullet);

  console.log("Bullet created at:", bullet.position);
}
const keys = {};

// Track key states
window.addEventListener("keydown", (event) => {
  keys[event.key.toLowerCase()] = true;
});

window.addEventListener("keyup", (event) => {
  keys[event.key.toLowerCase()] = false;
});

// Movement function
function handleMovement() {
  let baseForce = 50;
  cubeBody.velocity.x *= 0.8; // Damping
  cubeBody.velocity.z *= 0.8; // Damping

  const direction = new THREE.Vector3();
  camera.getWorldDirection(direction);
  const right = new THREE.Vector3();
  right.crossVectors(camera.up, direction).normalize();

  let isGrounded = true; // Start as grounded
  const groundThreshold = 0.1; // How close to ground to consider "landed"

  const movementKeys = keys["s"] || keys["w"] || keys["d"] || keys["a"];
  isMoving = movementKeys;

  // Sprint mechanics
  if (movementKeys) {
    keyHoldTime += 1 / 60; // Increment by frame time
    isMoving = true;

    if (keyHoldTime > 1.5) {
      isSprinting = true;
      baseForce = 80; // Increased speed when sprinting
    }
  } else {
    keyHoldTime = 0;
    isSprinting = false;
  }

  if (keys["s"]) {
    cubeBody.applyForce(
      new CANNON.Vec3(-direction.x * baseForce, 0, -direction.z * baseForce),
      cubeBody.position
    );
  }
  if (keys["w"]) {
    cubeBody.applyForce(
      new CANNON.Vec3(direction.x * baseForce, 0, direction.z * baseForce),
      cubeBody.position
    );
  }
  if (keys["d"]) {
    cubeBody.applyForce(
      new CANNON.Vec3(-right.x * baseForce, 0, -right.z * baseForce),
      cubeBody.position
    );
  }
  if (keys["a"]) {
    cubeBody.applyForce(
      new CANNON.Vec3(right.x * baseForce, 0, right.z * baseForce),
      cubeBody.position
    );
  }
  if (keys[" "] && isGrounded) {
    cubeBody.velocity.y = 8;
    isGrounded = false;
  }
}

// Animation clock for smooth updates
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const deltaTime = clock.getDelta();

  handleMovement();

  // Step physics simulation
  world.step(1 / 60);

  // Sync falling bricks with physics
  bricks.forEach((brick) => {
    if (brick.falling && !brick.destroyed) {
      brick.mesh.position.copy(brick.body.position);
      brick.mesh.quaternion.copy(brick.body.quaternion);
    }
  });

  // Update bullets
  for (let i = bullets.length - 1; i >= 0; i--) {
    const bullet = bullets[i];

    // Move bullet
    const deltaTime = 1 / 60;
    const oldPosition = bullet.position.clone();

    // Apply gravity if bullet has hit something
    if (bullet.userData.hasHit) {
      bullet.userData.velocity.y -= 9.82 * deltaTime; // Gravity
    }

    bullet.position.add(
      bullet.userData.velocity.clone().multiplyScalar(deltaTime)
    );

    // Stop bullet if it hits the ground
    if (bullet.position.y <= 0.2) {
      bullet.position.y = 0.2;
      bullet.userData.velocity.set(0, 0, 0); // Stop moving
    }

    // Decrease lifetime
    bullet.userData.life -= deltaTime;

    // Raycast for collision detection (only if not already hit)
    if (!bullet.userData.hasHit) {
      const direction = bullet.userData.velocity.clone().normalize();
      raycaster.set(oldPosition, direction);

      // Get all active brick meshes
      const activeBricks = bricks
        .filter((b) => !b.destroyed)
        .map((b) => b.mesh);
      const intersects = raycaster.intersectObjects(activeBricks);

      // Check if bullet hit something
      const moveDistance = bullet.userData.velocity.length() * deltaTime;
      const hitSomething =
        intersects.length > 0 && intersects[0].distance <= moveDistance;

      if (hitSomething) {
        // Find which brick was hit
        const hitBrick = bricks.find((b) => b.mesh === intersects[0].object);

        if (hitBrick) {
          hitBrick.hitCount++;
          console.log(`Brick hit ${hitBrick.hitCount} times`);

          // Destroy brick after 5 hits
          if (hitBrick.hitCount >= 5) {
            scene.remove(hitBrick.mesh);
            world.remove(hitBrick.body);
            hitBrick.destroyed = true;
            console.log("Brick destroyed!");

            // Check for unsupported bricks above
            checkUnsupportedBricks(hitBrick);
          }
        }

        // Create impact effect
        const impactGeometry = new THREE.SphereGeometry(0.3, 8, 8);
        const impactMaterial = new THREE.MeshBasicMaterial({
          color: 0xffff00,
          transparent: true,
          opacity: 0.8,
        });
        const impact = new THREE.Mesh(impactGeometry, impactMaterial);
        impact.position.copy(intersects[0].point);
        scene.add(impact);

        // Remove impact effect after short time
        setTimeout(() => {
          scene.remove(impact);
        }, 200);

        // Make bullet fall down after hit
        bullet.userData.hasHit = true;
        bullet.userData.velocity.multiplyScalar(0.3); // Reduce speed
        bullet.userData.life = 10.0; // Extend life to see it fall

        console.log("Bullet hit at:", intersects[0].point);
      }
    }

    // Remove bullet only when lifetime expired (keep visible bullets)
    if (bullet.userData.life <= 0) {
      scene.remove(bullet);
      bullets.splice(i, 1);
    }
  }

  // Sync Three.js objects with physics bodies
  cube.position.copy(cubeBody.position);

  // Sync character model with physics body
  if (character) {
    character.position.copy(cubeBody.position);
    character.position.y -= 0.5; // Adjust to ground level

    // Switch animations based on movement and state
    if (mixer) {
      // Don't change animation if shooting animation is playing
      const isShootingPlaying =
        animations["mixamo.com"] && animations["mixamo.com"].isRunning();

      if (!isShootingPlaying && !isShowingShootingCharacter) {
        let targetAnimation = "rig|idle"; // Default

        // Check if actually jumping/falling (not just small physics movements)
        if (cubeBody.velocity.y > 2) {
          targetAnimation = "rig|jump";
        } else if (cubeBody.velocity.y < -2) {
          targetAnimation = "rig|jump"; // Use jump for falling too
        } else if (isMoving) {
          // On ground and moving
          targetAnimation = "rig|walk";
        } else {
          // Standing still - use static pose or idle
          targetAnimation = "rig|idle";
        }

        // Only switch animation if it's different from current
        if (
          animations[targetAnimation] &&
          currentAnimation !== targetAnimation
        ) {
          // Stop current animation
          if (currentAnimation && animations[currentAnimation]) {
            animations[currentAnimation].stop();
          }

          // Play new animation
          animations[targetAnimation].reset();
          animations[targetAnimation].play();
          currentAnimation = targetAnimation;
          console.log("Switched to animation:", targetAnimation);
        }
      }

      // Update animation mixer
      mixer.update(deltaTime);
    }

    // Update shooting mixer if showing shooting character
    if (shootingMixer && isShowingShootingCharacter) {
      shootingMixer.update(deltaTime);
    }

    // Rotate character based on camera aim direction
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    const targetAngle = Math.atan2(direction.x, direction.z);
    character.rotation.y = targetAngle;
  }

  // Position gun with character for TPP view
  if (gun && character) {
    // Attach gun to character's position
    gun.position.copy(character.position);
    gun.position.add(new THREE.Vector3(0.3, 0.8, 0.2)); // Offset for hand position

    // Make gun rotate with character
    gun.rotation.y = character.rotation.y;

    // Add slight aim adjustment towards camera direction
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    const aimOffset =
      Math.atan2(direction.x, direction.z) - character.rotation.y;
    gun.rotation.y += aimOffset * 0.3; // Partial aim adjustment
  }

  // Position camera for third-person view (TPP) behind character
  const cameraDistance = 3;
  const cameraHeight = 2;

  // Calculate camera position with mouse rotation
  const offsetX = Math.sin(cameraAngleY) * cameraDistance;
  const offsetZ = Math.cos(cameraAngleY) * cameraDistance;
  const offsetY = Math.sin(cameraAngleX) * cameraDistance;

  camera.position.x = cubeBody.position.x + offsetX;
  camera.position.y = cubeBody.position.y + cameraHeight + offsetY;
  camera.position.z = cubeBody.position.z + offsetZ;

  // Look at the character
  camera.lookAt(
    cubeBody.position.x,
    cubeBody.position.y + 1,
    cubeBody.position.z
  );

  renderer.render(scene, camera);
}

// Handle window resize
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();
