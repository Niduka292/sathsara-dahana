// scripts/load-test-lightshow.mjs
import { initializeApp } from "firebase/app";
import {
  getDatabase,
  ref,
  onValue,
  goOffline,
  push,
  set,
  onDisconnect,
} from "firebase/database";
import fs from "node:fs";
import path from "node:path";

// 1. Read Firebase config from .env.local
const envPath = path.resolve(process.cwd(), ".env.local");
if (!fs.existsSync(envPath)) {
  console.error("❌ .env.local not found in project root!");
  process.exit(1);
}

const envFile = fs.readFileSync(envPath, "utf8");
const env = Object.fromEntries(
  envFile
    .split("\n")
    .filter((line) => line.includes("=") && !line.trim().startsWith("#"))
    .map((line) => {
      const idx = line.indexOf("=");
      return [
        line.slice(0, idx).trim(),
        line.slice(idx + 1).trim().replace(/^["']|["']$/g, ""),
      ];
    })
);

const firebaseConfig = {
  apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  databaseURL: env.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
  projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

// Parse command line arguments:
const args = process.argv.slice(2);
const countArg = args.find((a) => !a.startsWith("--"));
const TARGET_USERS = countArg ? parseInt(countArg, 10) : 1000;
const WITH_PRESENCE = args.includes("--presence");

// Gentle ramp up
const RAMP_UP_BATCH = 20;
const RAMP_UP_INTERVAL_MS = 200;

console.log("\n===========================================================");
console.log(`🚀 SATHSARA DAHANA LIGHTSHOW LOAD TEST`);
console.log(`🎯 Target Concurrent Users : ${TARGET_USERS}`);
console.log(`📡 Database URL            : ${firebaseConfig.databaseURL}`);
console.log(
  `👥 Presence Simulation     : ${
    WITH_PRESENCE
      ? "ON (Writes to lightshow/sessions)"
      : "OFF (Listeners only - Recommended)"
  }`
);
console.log("===========================================================\n");

let connectedCount = 0;
let updatesReceived = 0;
let realProbeLatency = 0;
const apps = [];

// ── 1. DEDICATED PROBE CLIENT ────────────────────────────────────────────────
// Client #0 is an isolated probe that measures TRUE end-to-end network latency
// unaffected by the thousands of background load-generating sockets.
function initProbeClient() {
  const probeApp = initializeApp(firebaseConfig, "probe-master");
  const probeDb = getDatabase(probeApp);
  const stateRef = ref(probeDb, "lightshow/state");

  onValue(stateRef, (snapshot) => {
    const val = snapshot.val();
    if (val && val.updatedAt) {
      const lat = Date.now() - val.updatedAt;
      if (lat >= 0 && lat < 10000) {
        realProbeLatency = lat;
      }
    }
  });

  apps.push(probeApp);
}

// ── 2. LOAD GENERATING WORKER CLIENTS ────────────────────────────────────────
function createWorkerClient(id) {
  try {
    const app = initializeApp(firebaseConfig, `load-client-${id}`);
    const db = getDatabase(app);
    const stateRef = ref(db, "lightshow/state");
    const connectedRef = ref(db, ".info/connected");

    let isConnected = false;
    let sessionRef = null;

    onValue(connectedRef, (snap) => {
      const online = snap.val() === true;
      if (online && !isConnected) {
        isConnected = true;
        connectedCount++;

        if (WITH_PRESENCE) {
          if (!sessionRef) {
            sessionRef = push(ref(db, "lightshow/sessions"));
          }
          set(sessionRef, { joinedAt: Date.now(), virtual: true }).catch(
            () => {}
          );
          onDisconnect(sessionRef).remove();
        }
      } else if (!online && isConnected) {
        isConnected = false;
        connectedCount = Math.max(0, connectedCount - 1);
      }
    });

    // Worker clients just receive updates to generate real load on Firebase
    onValue(stateRef, () => {
      updatesReceived++;
    });

    apps.push(app);
  } catch (err) {
    console.error(`Failed to initialize client ${id}:`, err.message);
  }
}

// Start dedicated probe
initProbeClient();

// Ramp up load workers
let spawned = 0;
const rampTimer = setInterval(() => {
  const toSpawn = Math.min(RAMP_UP_BATCH, TARGET_USERS - spawned);
  for (let i = 0; i < toSpawn; i++) {
    createWorkerClient(spawned + i);
  }
  spawned += toSpawn;

  if (spawned >= TARGET_USERS) {
    clearInterval(rampTimer);
    console.log(
      `\n✅ All ${TARGET_USERS} virtual clients spawned! Holding connections...\n`
    );
  }
}, RAMP_UP_INTERVAL_MS);

// Live dashboard stats
setInterval(() => {
  process.stdout.write(
    `\r👥 Active Connections: ${connectedCount}/${TARGET_USERS} | ⚡ Total Updates: ${updatesReceived} | ⏱️ True Network Latency: ${realProbeLatency}ms   `
  );
}, 400);

// Graceful exit on Ctrl+C
process.on("SIGINT", () => {
  console.log("\n\n🛑 Disconnecting all virtual clients from Firebase...");
  apps.forEach((app) => {
    try {
      goOffline(getDatabase(app));
    } catch {}
  });
  console.log("✅ All connections closed cleanly. Load test finished.\n");
  process.exit(0);
});
