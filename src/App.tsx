/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Coins,
  Home,
  Pause,
  Play,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';

// ============================================================================
// Constants & Types
// ============================================================================

const PLAY_COLS = 7;
const START_COL = 3;
const HOP_DURATION = 0.135; // seconds
const COIN_SCORE_VALUE = 5;
const STORAGE_KEY = 'chicken_road_adventure_save_v1';
const INK = '#2B241D';

type GamePhase = 'MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';
type Direction = 'up' | 'down' | 'left' | 'right';
type VehicleType = 'sedan' | 'hatchback' | 'van' | 'truck';

interface SaveData {
  bestScore: number;
  totalCoins: number;
  muted: boolean;
}

interface HudSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  coins: number;
  totalCoins: number;
  newRecord: boolean;
  muted: boolean;
  speedStage: number;
}

interface FlowerProp {
  x: number; // tile units (can be outside 0..PLAY_COLS for scenery)
  yOffset: number; // -0.36..0.36 within row
  color: string;
  size: number;
  phase: number;
}

interface ObstacleProp {
  col: number;
  kind: 'tree' | 'bush' | 'hay';
  scale: number;
  shade: number;
}

interface CoinItem {
  col: number;
  collected: boolean;
  phase: number;
}

interface Vehicle {
  id: number;
  type: VehicleType;
  x: number; // left edge in tile units
  width: number; // in tile units
  bodyColor: string;
  roofColor: string;
  stripeColor: string;
  dir: 1 | -1;
  bobOffset: number;
  honked: boolean;
}

interface RoadRowData {
  index: number;
  kind: 'road';
  dir: 1 | -1;
  baseSpeed: number; // tiles per second
  vehicleTypePool: VehicleType[];
  spawnMinGap: number; // tile units
  spawnMaxGap: number;
  vehicles: Vehicle[];
  coins: CoinItem[];
  roadVariant: number; // 0 or 1 subtle asphalt alternation
  speckles: Array<{ x: number; y: number; r: number; light: boolean }>;
  laneEdgeTop: boolean;
  laneEdgeBottom: boolean;
  sameDirAbove: boolean;
  sameDirBelow: boolean;
  hasRoadAbove: boolean;
  hasRoadBelow: boolean;
}

interface GrassRowData {
  index: number;
  kind: 'grass';
  shade: number;
  obstacles: ObstacleProp[];
  blockedCols: Set<number>;
  coins: CoinItem[];
  flowers: FlowerProp[];
  sideTreesLeft: number[];
  sideTreesRight: number[];
}

type WorldRow = RoadRowData | GrassRowData;

interface Particle {
  x: number; // tile units
  y: number; // row units (world Y increases upward)
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  stroke?: boolean;
  kind: 'dust' | 'feather' | 'spark' | 'ring';
  rot: number;
  vrot: number;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface Butterfly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  color: string;
}

interface PlayerState {
  col: number;
  row: number;
  fromCol: number;
  fromRow: number;
  visualCol: number;
  visualRow: number;
  facing: Direction;
  hopping: boolean;
  hopTime: number;
  queuedDir: Direction | null;
  blinkTimer: number;
  blinking: boolean;
  crashed: boolean;
  crashTime: number;
  crashSpin: number;
  crashPushX: number;
  squash: number; // vertical landing squash timer
}

interface LayoutMetrics {
  viewW: number;
  viewH: number;
  dpr: number;
  tileSize: number;
  originX: number;
  isMobile: boolean;
  anchorY: number;
  minVisibleCol: number;
  maxVisibleCol: number;
}

interface EngineState {
  phase: GamePhase;
  rows: Map<number, WorldRow>;
  highestGeneratedRow: number;
  lastOpenCol: number;
  consecutiveRoads: number;
  consecutiveGrass: number;
  lastRoadDir: 1 | -1;
  player: PlayerState;
  cameraRow: number;
  maxRow: number;
  score: number;
  coins: number;
  bestScore: number;
  totalCoins: number;
  runStartBest: number;
  newRecord: boolean;
  recordPlayed: boolean;
  muted: boolean;
  elapsed: number;
  shakeTime: number;
  shakeIntensity: number;
  nextVehicleId: number;
  lastHornTime: number;
  particles: Particle[];
  floatingTexts: FloatingText[];
  butterflies: Butterfly[];
  reducedMotion: boolean;
  layout: LayoutMetrics;
  lastSnapshotKey: string;
}

// Color palettes for vibrant illustrated vehicles
const SEDAN_COLORS = [
  { body: '#EF5347', roof: '#FF7D72', stripe: '#FDE0DC' },
  { body: '#3B9DF5', roof: '#79C1FF', stripe: '#E0F2FE' },
  { body: '#27B892', roof: '#60DCB9', stripe: '#D1FAE5' },
  { body: '#F6C23E', roof: '#FFE07A', stripe: '#FEF3C7' },
  { body: '#8C6CF2', roof: '#B49CFF', stripe: '#EDE9FE' },
];

const HATCH_COLORS = [
  { body: '#F9832B', roof: '#FFB067', stripe: '#FFEDD5' },
  { body: '#EA5C9E', roof: '#FF91C3', stripe: '#FCE7F3' },
  { body: '#75C93B', roof: '#A6E66D', stripe: '#ECFCCB' },
  { body: '#EFE7D3', roof: '#FFFDF5', stripe: '#E0483A' },
];

const VAN_COLORS = [
  { body: '#FAF2DF', roof: '#FFFFFF', stripe: '#E0483A' },
  { body: '#35B3C4', roof: '#73D6E3', stripe: '#FFF8E6' },
  { body: '#4A7BD9', roof: '#7CA4F0', stripe: '#FFD24C' },
];

const TRUCK_COLORS = [
  { body: '#F4F1EA', roof: '#FFFFFF', stripe: '#E0483A' },
  { body: '#F6F2E4', roof: '#FFFFFF', stripe: '#2B8A3E' },
  { body: '#E8F1FA', roof: '#FFFFFF', stripe: '#2563EB' },
  { body: '#FFF1DB', roof: '#FFFFFF', stripe: '#EA580C' },
];

const FLOWER_COLORS = ['#FFFDF4', '#FFE159', '#FF9FBE', '#A8E6FF'];
const BUTTERFLY_COLORS = ['#FFE159', '#FF9FBE', '#FFFDF4', '#9AE6FF'];

// ============================================================================
// Persistence Helpers
// ============================================================================

function loadSaveData(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bestScore: 0, totalCoins: 0, muted: false };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      bestScore: typeof parsed.bestScore === 'number' && parsed.bestScore >= 0 ? Math.floor(parsed.bestScore) : 0,
      totalCoins: typeof parsed.totalCoins === 'number' && parsed.totalCoins >= 0 ? Math.floor(parsed.totalCoins) : 0,
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { bestScore: 0, totalCoins: 0, muted: false };
  }
}

function persistSaveData(data: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private-mode errors silently
  }
}

// ============================================================================
// Procedural Web Audio Synthesizer
// ============================================================================

class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  public unlock(): void {
    if (this.muted) return;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // Ignore if audio is blocked
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  public playHop(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(290, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.085);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playCoin(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [880, 1318.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  public playRecord(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.075;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.095, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  public playHorn(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.11].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 950;
      const t = now + offset;
      osc.frequency.setValueAtTime(340, t);
      osc.frequency.setValueAtTime(332, t + 0.07);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.032, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.095);
    });
  }

  public playCrash(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Soft cartoon thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(160, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    thudGain.gain.setValueAtTime(0.22, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thud.connect(thudGain);
    thudGain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.25);

    // Funny descending chicken wobble
    const cluck = ctx.createOscillator();
    const cluckGain = ctx.createGain();
    cluck.type = 'sine';
    cluck.frequency.setValueAtTime(640, now + 0.04);
    cluck.frequency.exponentialRampToValueAtTime(240, now + 0.34);
    cluckGain.gain.setValueAtTime(0.001, now + 0.04);
    cluckGain.gain.linearRampToValueAtTime(0.09, now + 0.07);
    cluckGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    cluck.connect(cluckGain);
    cluckGain.connect(ctx.destination);
    cluck.start(now + 0.04);
    cluck.stop(now + 0.37);
  }

  public playClick(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(460, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.045);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }
}

// ============================================================================
// Procedural World Generator
// ============================================================================

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function getSpeedMultiplier(rowIndex: number): number {
  // Smooth escalating difficulty from 1.0x up to ~2.18x
  const clamped = Math.max(0, rowIndex);
  return Math.min(2.18, 1 + clamped * 0.0115);
}

function getSpeedStage(maxRow: number): number {
  return Math.min(10, Math.floor(maxRow / 12) + 1);
}

function vehicleWidthForType(type: VehicleType): number {
  switch (type) {
    case 'hatchback':
      return 1.08;
    case 'sedan':
      return 1.38;
    case 'van':
      return 1.66;
    case 'truck':
      return 2.25;
  }
}

function pickVehiclePalette(type: VehicleType) {
  switch (type) {
    case 'hatchback':
      return pick(HATCH_COLORS);
    case 'sedan':
      return pick(SEDAN_COLORS);
    case 'van':
      return pick(VAN_COLORS);
    case 'truck':
      return pick(TRUCK_COLORS);
  }
}

function createVehicle(
  state: EngineState,
  lane: RoadRowData,
  x: number
): Vehicle {
  const type = pick(lane.vehicleTypePool);
  const palette = pickVehiclePalette(type);
  const width = vehicleWidthForType(type);
  return {
    id: state.nextVehicleId++,
    type,
    x,
    width,
    bodyColor: palette.body,
    roofColor: palette.roof,
    stripeColor: palette.stripe,
    dir: lane.dir,
    bobOffset: Math.random() * Math.PI * 2,
    honked: false,
  };
}

function makeGrassRow(state: EngineState, index: number, isStartSafe: boolean): GrassRowData {
  const obstacles: ObstacleProp[] = [];
  const blockedCols = new Set<number>();
  const coins: CoinItem[] = [];

  if (!isStartSafe && index > 1) {
    // Keep at least 3 open columns, guaranteeing continuity with lastOpenCol
    const safeCenter = Math.max(1, Math.min(PLAY_COLS - 2, state.lastOpenCol));
    const guaranteedOpen = new Set<number>([safeCenter]);
    // Randomly shift path slightly
    if (Math.random() < 0.5 && safeCenter > 0) {
      guaranteedOpen.add(safeCenter - 1);
      state.lastOpenCol = safeCenter - 1;
    } else if (safeCenter < PLAY_COLS - 1) {
      guaranteedOpen.add(safeCenter + 1);
      state.lastOpenCol = safeCenter + 1;
    }

    const obstacleChance = index < 6 ? 0.16 : 0.24;
    let added = 0;
    for (let c = 0; c < PLAY_COLS; c++) {
      if (guaranteedOpen.has(c)) continue;
      if (added >= 3) break;
      if (Math.random() < obstacleChance) {
        blockedCols.add(c);
        const r = Math.random();
        const kind: ObstacleProp['kind'] = r < 0.58 ? 'tree' : r < 0.85 ? 'bush' : 'hay';
        obstacles.push({
          col: c,
          kind,
          scale: randRange(0.9, 1.08),
          shade: Math.random(),
        });
        added++;
      }
    }

    // Place a bonus coin on an open grass tile sometimes
    if (Math.random() < 0.36) {
      const openCols: number[] = [];
      for (let c = 0; c < PLAY_COLS; c++) {
        if (!blockedCols.has(c)) openCols.push(c);
      }
      if (openCols.length > 0) {
        coins.push({
          col: pick(openCols),
          collected: false,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }
  } else if (index === 0) {
    // Place one friendly coin ahead on row 1? Handled when row 1 generates.
    state.lastOpenCol = START_COL;
  }

  // Cheerful scattered wildflowers across the meadow
  const flowers: FlowerProp[] = [];
  const flowerCount = 5 + Math.floor(Math.random() * 5);
  for (let i = 0; i < flowerCount; i++) {
    const inSide = Math.random() < 0.45;
    const x = inSide
      ? Math.random() < 0.5
        ? randRange(-5.5, -0.35)
        : randRange(PLAY_COLS + 0.35, PLAY_COLS + 5.5)
      : randRange(0.2, PLAY_COLS - 0.2);
    flowers.push({
      x,
      yOffset: randRange(-0.34, 0.34),
      color: pick(FLOWER_COLORS),
      size: randRange(3.0, 4.8),
      phase: Math.random() * Math.PI * 2,
    });
  }

  // Scenery trees flanking the country lane corridor
  const sideTreesLeft: number[] = [];
  const sideTreesRight: number[] = [];
  if (Math.random() < 0.55) {
    sideTreesLeft.push(-randRange(1.4, 3.2));
  }
  if (Math.random() < 0.55) {
    sideTreesRight.push(PLAY_COLS + randRange(1.4, 3.2));
  }
  if (Math.random() < 0.3) {
    sideTreesLeft.push(-randRange(3.8, 6.2));
  }
  if (Math.random() < 0.3) {
    sideTreesRight.push(PLAY_COLS + randRange(3.8, 6.2));
  }

  return {
    index,
    kind: 'grass',
    shade: Math.abs(index) % 2,
    obstacles,
    blockedCols,
    coins,
    flowers,
    sideTreesLeft,
    sideTreesRight,
  };
}

function makeRoadRow(state: EngineState, index: number): RoadRowData {
  const speedMult = getSpeedMultiplier(index);
  // Alternate direction frequently for dynamic crossings
  const dir: 1 | -1 = Math.random() < 0.72 ? (state.lastRoadDir === 1 ? -1 : 1) : state.lastRoadDir;
  state.lastRoadDir = dir;

  // Base speed varies slightly per lane while escalating with distance
  const rawBase = randRange(1.38, 2.08) * speedMult;
  const baseSpeed = Math.min(4.4, rawBase);

  // Mix in more trucks and vans as distance climbs
  const vehicleTypePool: VehicleType[] =
    index < 6
      ? ['sedan', 'hatchback', 'sedan', 'van']
      : index < 18
        ? ['sedan', 'hatchback', 'van', 'truck']
        : ['sedan', 'hatchback', 'van', 'truck', 'truck', 'sedan'];

  // Guaranteed passable spacing even at higher speeds
  const spawnMinGap = Math.max(1.88, 2.65 - index * 0.006);
  const spawnMaxGap = spawnMinGap + Math.max(1.25, 2.4 - index * 0.008);

  const speckles: RoadRowData['speckles'] = [];
  for (let i = 0; i < 16; i++) {
    speckles.push({
      x: randRange(-6, PLAY_COLS + 6),
      y: randRange(-0.4, 0.4),
      r: randRange(0.9, 2.1),
      light: Math.random() < 0.55,
    });
  }

  const lane: RoadRowData = {
    index,
    kind: 'road',
    dir,
    baseSpeed,
    vehicleTypePool,
    spawnMinGap,
    spawnMaxGap,
    vehicles: [],
    coins: [],
    roadVariant: Math.abs(index) % 2,
    speckles,
    laneEdgeTop: false,
    laneEdgeBottom: false,
    sameDirAbove: false,
    sameDirBelow: false,
    hasRoadAbove: false,
    hasRoadBelow: false,
  };

  // Pre-populate vehicles across the wide road range so screen is immediately lively
  const spanMin = -8.5;
  const spanMax = PLAY_COLS + 8.5;
  let cursor = spanMin + randRange(0, 1.8);
  while (cursor < spanMax) {
    const v = createVehicle(state, lane, cursor);
    lane.vehicles.push(v);
    cursor += v.width + randRange(spawnMinGap, spawnMaxGap);
  }

  // Reward daring road crossings with golden coins
  if (Math.random() < (index <= 4 ? 0.55 : 0.4)) {
    const coinCol = Math.floor(Math.random() * PLAY_COLS);
    lane.coins.push({
      col: coinCol,
      collected: false,
      phase: Math.random() * Math.PI * 2,
    });
    // Occasionally drop a twin coin beside it
    if (Math.random() < 0.25 && coinCol + 1 < PLAY_COLS) {
      lane.coins.push({
        col: coinCol + 1,
        collected: false,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  return lane;
}

function refreshRoadNeighbors(rows: Map<number, WorldRow>, index: number): void {
  const row = rows.get(index);
  if (!row || row.kind !== 'road') return;
  const above = rows.get(index + 1);
  const below = rows.get(index - 1);
  row.hasRoadAbove = above?.kind === 'road';
  row.hasRoadBelow = below?.kind === 'road';
  row.laneEdgeTop = !row.hasRoadAbove;
  row.laneEdgeBottom = !row.hasRoadBelow;
  row.sameDirAbove = above?.kind === 'road' && above.dir === row.dir;
  row.sameDirBelow = below?.kind === 'road' && below.dir === row.dir;
}

function generateNextRow(state: EngineState): void {
  const nextIndex = state.highestGeneratedRow + 1;
  state.highestGeneratedRow = nextIndex;

  let row: WorldRow;
  if (nextIndex <= 1) {
    row = makeGrassRow(state, nextIndex, true);
    if (nextIndex === 1) {
      // Friendly introductory coin right ahead of the chicken!
      row.coins.push({
        col: START_COL,
        collected: false,
        phase: 0,
      });
    }
    state.consecutiveGrass++;
    state.consecutiveRoads = 0;
  } else if (nextIndex <= 3) {
    // Immediate welcoming 2-lane road right in view from the start
    row = makeRoadRow(state, nextIndex);
    state.consecutiveRoads++;
    state.consecutiveGrass = 0;
  } else {
    const maxRoadBurst = nextIndex < 10 ? 2 : nextIndex < 24 ? 3 : 4;
    if (state.consecutiveRoads >= maxRoadBurst) {
      row = makeGrassRow(state, nextIndex, false);
      state.consecutiveGrass = 1;
      state.consecutiveRoads = 0;
    } else if (state.consecutiveGrass >= 2) {
      row = makeRoadRow(state, nextIndex);
      state.consecutiveRoads = 1;
      state.consecutiveGrass = 0;
    } else if (state.consecutiveRoads > 0) {
      const continueChance = nextIndex < 12 ? 0.56 : 0.72;
      if (Math.random() < continueChance) {
        row = makeRoadRow(state, nextIndex);
        state.consecutiveRoads++;
      } else {
        row = makeGrassRow(state, nextIndex, false);
        state.consecutiveGrass = 1;
        state.consecutiveRoads = 0;
      }
    } else {
      // On grass: usually step straight into a road
      if (Math.random() < 0.74) {
        row = makeRoadRow(state, nextIndex);
        state.consecutiveRoads = 1;
        state.consecutiveGrass = 0;
      } else {
        row = makeGrassRow(state, nextIndex, false);
        state.consecutiveGrass++;
      }
    }
  }

  state.rows.set(nextIndex, row);
  refreshRoadNeighbors(state.rows, nextIndex);
  refreshRoadNeighbors(state.rows, nextIndex - 1);
  refreshRoadNeighbors(state.rows, nextIndex + 1);
}

function seedWorld(state: EngineState): void {
  state.rows.clear();
  state.highestGeneratedRow = -1;
  state.lastOpenCol = START_COL;
  state.consecutiveRoads = 0;
  state.consecutiveGrass = 0;
  state.lastRoadDir = Math.random() < 0.5 ? 1 : -1;
  state.particles = [];
  state.floatingTexts = [];
  state.nextVehicleId = 1;

  // Scenic meadow rows behind the starting line
  for (let i = -4; i <= -1; i++) {
    state.rows.set(i, makeGrassRow(state, i, true));
  }

  // Generate generously ahead
  for (let i = 0; i <= 26; i++) {
    generateNextRow(state);
  }

  // Ambient sunny butterflies
  state.butterflies = [];
  for (let i = 0; i < 4; i++) {
    state.butterflies.push({
      x: randRange(0.3, PLAY_COLS - 0.3),
      y: randRange(0.5, 11),
      vx: randRange(-0.55, 0.55),
      vy: randRange(-0.25, 0.25),
      phase: Math.random() * Math.PI * 2,
      color: pick(BUTTERFLY_COLORS),
    });
  }
}

function createInitialPlayer(): PlayerState {
  return {
    col: START_COL,
    row: 0,
    fromCol: START_COL,
    fromRow: 0,
    visualCol: START_COL,
    visualRow: 0,
    facing: 'up',
    hopping: false,
    hopTime: 0,
    queuedDir: null,
    blinkTimer: randRange(1.8, 3.6),
    blinking: false,
    crashed: false,
    crashTime: 0,
    crashSpin: 0,
    crashPushX: 0,
    squash: 0,
  };
}

// ============================================================================
// Cartoon Canvas Drawing Helpers
// ============================================================================

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function rowToScreenY(row: number, state: EngineState): number {
  const { anchorY, tileSize } = state.layout;
  return anchorY - (row - state.cameraRow) * tileSize;
}

function colToScreenX(col: number, state: EngineState): number {
  const { originX, tileSize } = state.layout;
  return originX + col * tileSize;
}

function drawTree(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tile: number,
  scale: number,
  shade: number
): void {
  const s = tile * scale;
  // Ground shadow
  ctx.fillStyle = 'rgba(34, 59, 20, 0.28)';
  ctx.beginPath();
  ctx.ellipse(cx + s * 0.04, cy + s * 0.24, s * 0.36, s * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Trunk
  ctx.fillStyle = '#8C5A32';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, tile * 0.042);
  drawRoundedRect(ctx, cx - s * 0.11, cy - s * 0.04, s * 0.22, s * 0.3, s * 0.06);
  ctx.fill();
  ctx.stroke();

  // Leaf canopy puffs
  const darkLeaf = shade > 0.5 ? '#2F8F3D' : '#3C9B3A';
  const midLeaf = shade > 0.5 ? '#48B349' : '#58BD48';
  const hiLeaf = '#80D45C';

  ctx.fillStyle = darkLeaf;
  ctx.beginPath();
  ctx.arc(cx, cy - s * 0.16, s * 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = midLeaf;
  ctx.beginPath();
  ctx.arc(cx - s * 0.14, cy - s * 0.2, s * 0.22, 0, Math.PI * 2);
  ctx.arc(cx + s * 0.15, cy - s * 0.18, s * 0.21, 0, Math.PI * 2);
  ctx.arc(cx, cy - s * 0.3, s * 0.24, 0, Math.PI * 2);
  ctx.fill();

  // Soft sunlit highlight
  ctx.fillStyle = hiLeaf;
  ctx.beginPath();
  ctx.arc(cx - s * 0.1, cy - s * 0.34, s * 0.11, 0, Math.PI * 2);
  ctx.fill();

  // Tiny cheerful red apples on every few trees
  if (shade > 0.65) {
    ctx.fillStyle = '#E0483A';
    ctx.beginPath();
    ctx.arc(cx + s * 0.14, cy - s * 0.15, s * 0.055, 0, Math.PI * 2);
    ctx.arc(cx - s * 0.16, cy - s * 0.08, s * 0.05, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBush(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tile: number,
  scale: number,
  shade: number
): void {
  const s = tile * scale;
  ctx.fillStyle = 'rgba(34, 59, 20, 0.24)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + s * 0.18, s * 0.36, s * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, tile * 0.04);
  ctx.fillStyle = shade > 0.5 ? '#35943B' : '#43A342';
  ctx.beginPath();
  ctx.arc(cx - s * 0.16, cy + s * 0.04, s * 0.2, 0, Math.PI * 2);
  ctx.arc(cx + s * 0.16, cy + s * 0.04, s * 0.2, 0, Math.PI * 2);
  ctx.arc(cx, cy - s * 0.07, s * 0.23, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#6ECB52';
  ctx.beginPath();
  ctx.arc(cx - s * 0.06, cy - s * 0.12, s * 0.11, 0, Math.PI * 2);
  ctx.fill();

  // Berry dots
  ctx.fillStyle = shade > 0.45 ? '#F25C6E' : '#FFD447';
  ctx.beginPath();
  ctx.arc(cx + s * 0.12, cy + s * 0.02, s * 0.042, 0, Math.PI * 2);
  ctx.arc(cx - s * 0.15, cy + s * 0.06, s * 0.04, 0, Math.PI * 2);
  ctx.fill();
}

function drawHayBale(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tile: number,
  scale: number
): void {
  const s = tile * scale;
  ctx.fillStyle = 'rgba(43, 36, 29, 0.22)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + s * 0.2, s * 0.36, s * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, tile * 0.04);
  ctx.fillStyle = '#EBB746';
  drawRoundedRect(ctx, cx - s * 0.32, cy - s * 0.16, s * 0.64, s * 0.36, s * 0.1);
  ctx.fill();
  ctx.stroke();

  // Highlight stripe & straw twine
  ctx.fillStyle = '#FAD36B';
  drawRoundedRect(ctx, cx - s * 0.28, cy - s * 0.12, s * 0.56, s * 0.12, s * 0.06);
  ctx.fill();

  ctx.fillStyle = '#B8762E';
  ctx.fillRect(cx - s * 0.18, cy - s * 0.155, s * 0.05, s * 0.35);
  ctx.fillRect(cx + s * 0.13, cy - s * 0.155, s * 0.05, s * 0.35);
}

function drawFencePost(
  ctx: CanvasRenderingContext2D,
  x: number,
  rowCenterY: number,
  tile: number,
  showRailRight: boolean
): void {
  const railW = tile * 0.42;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.5, tile * 0.032);

  if (showRailRight) {
    ctx.fillStyle = '#C68C52';
    drawRoundedRect(ctx, x - railW * 0.5, rowCenterY - tile * 0.14, railW, tile * 0.11, 3);
    ctx.fill();
    ctx.stroke();
  }

  // Post shadow
  ctx.fillStyle = 'rgba(34, 59, 20, 0.24)';
  ctx.beginPath();
  ctx.ellipse(x + 2, rowCenterY + tile * 0.19, tile * 0.13, tile * 0.06, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wooden post
  ctx.fillStyle = '#B2763F';
  drawRoundedRect(ctx, x - tile * 0.09, rowCenterY - tile * 0.24, tile * 0.18, tile * 0.42, tile * 0.05);
  ctx.fill();
  ctx.stroke();

  // Post cap highlight
  ctx.fillStyle = '#D9A166';
  ctx.fillRect(x - tile * 0.055, rowCenterY - tile * 0.21, tile * 0.11, tile * 0.09);
}

function drawGrassBackground(ctx: CanvasRenderingContext2D, row: GrassRowData, state: EngineState): void {
  const { viewW, tileSize, originX } = state.layout;
  const centerY = rowToScreenY(row.index, state);
  const topY = centerY - tileSize * 0.5;

  // Alternating lush mowed meadow bands
  ctx.fillStyle = row.shade === 0 ? '#79C44F' : '#6CB743';
  ctx.fillRect(0, topY - 1, viewW, tileSize + 2);

  // Slightly brighter central lane strip for effortless figure-ground readability
  ctx.fillStyle = row.shade === 0 ? 'rgba(255, 251, 224, 0.09)' : 'rgba(255, 251, 224, 0.045)';
  ctx.fillRect(originX, topY, PLAY_COLS * tileSize, tileSize);

  // Grass tuft ticks
  ctx.strokeStyle = 'rgba(54, 108, 30, 0.25)';
  ctx.lineWidth = Math.max(1.2, tileSize * 0.025);
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const gx = originX + (((row.index * 97 + i * 193) % (PLAY_COLS * 100)) / 100) * tileSize;
    const gy = centerY + (((row.index * 41 + i * 29) % 50) - 25) * (tileSize * 0.01);
    ctx.beginPath();
    ctx.moveTo(gx, gy + 4);
    ctx.lineTo(gx - 3, gy - 2);
    ctx.moveTo(gx, gy + 4);
    ctx.lineTo(gx + 3, gy - 3);
    ctx.stroke();
  }

  // Cheerful wildflowers gently swaying
  const sway = state.reducedMotion ? 0 : Math.sin(state.elapsed * 2.1 + row.index) * 1.4;
  for (const f of row.flowers) {
    const fx = colToScreenX(f.x, state) + sway * 0.4;
    const fy = centerY + f.yOffset * tileSize;
    if (fx < -20 || fx > viewW + 20) continue;
    ctx.fillStyle = '#3B8A2D';
    ctx.beginPath();
    ctx.arc(fx, fy + 1.5, f.size * 0.55, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = f.color;
    ctx.beginPath();
    ctx.arc(fx, fy, f.size * 0.85, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(fx, fy, f.size * 0.36, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft wooden country fence markers framing playable corridor
  const leftFenceX = originX - tileSize * 0.24;
  const rightFenceX = originX + PLAY_COLS * tileSize + tileSize * 0.24;
  drawFencePost(ctx, leftFenceX, centerY, tileSize, false);
  drawFencePost(ctx, rightFenceX, centerY, tileSize, false);

  // Subtle decorative horizontal fence rail linking out into the meadow
  ctx.fillStyle = '#C98E54';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.2, tileSize * 0.025);
  if (leftFenceX > 8) {
    ctx.fillRect(0, centerY - tileSize * 0.08, leftFenceX - tileSize * 0.08, tileSize * 0.09);
    ctx.strokeRect(-2, centerY - tileSize * 0.08, leftFenceX - tileSize * 0.06, tileSize * 0.09);
  }
  if (rightFenceX < viewW - 8) {
    ctx.fillRect(rightFenceX + tileSize * 0.08, centerY - tileSize * 0.08, viewW - rightFenceX, tileSize * 0.09);
    ctx.strokeRect(rightFenceX + tileSize * 0.08, centerY - tileSize * 0.08, viewW - rightFenceX + 4, tileSize * 0.09);
  }
}

function drawRoadBackground(ctx: CanvasRenderingContext2D, row: RoadRowData, state: EngineState): void {
  const { viewW, tileSize, originX } = state.layout;
  const centerY = rowToScreenY(row.index, state);
  const topY = centerY - tileSize * 0.5;
  const bottomY = centerY + tileSize * 0.5;

  // Warm asphalt base
  ctx.fillStyle = row.roadVariant === 0 ? '#3E4552' : '#363D49';
  ctx.fillRect(0, topY - 1, viewW, tileSize + 2);

  // Subtle tire track bands for tactile depth
  ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
  ctx.fillRect(0, centerY - tileSize * 0.25, viewW, tileSize * 0.14);
  ctx.fillRect(0, centerY + tileSize * 0.11, viewW, tileSize * 0.14);

  // Fine asphalt pebbles / grain
  for (const sp of row.speckles) {
    const sx = colToScreenX(sp.x, state);
    if (sx < -10 || sx > viewW + 10) continue;
    ctx.fillStyle = sp.light ? 'rgba(244, 239, 216, 0.09)' : 'rgba(20, 24, 32, 0.22)';
    ctx.beginPath();
    ctx.arc(sx, centerY + sp.y * tileSize, sp.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Painted direction chevron cues near both edges so player knows traffic flow at a glance
  const arrowSpacing = Math.max(tileSize * 2.5, 130);
  const arrowAlpha = 0.13;
  ctx.strokeStyle = `rgba(246, 241, 220, ${arrowAlpha})`;
  ctx.lineWidth = Math.max(2, tileSize * 0.055);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const offsetX = ((state.elapsed * row.baseSpeed * 18) % arrowSpacing) * row.dir;
  for (let ax = -arrowSpacing; ax < viewW + arrowSpacing; ax += arrowSpacing) {
    const px = ax + offsetX;
    const tip = tileSize * 0.14 * row.dir;
    const wing = tileSize * 0.14;
    ctx.beginPath();
    ctx.moveTo(px - tip, centerY - wing);
    ctx.lineTo(px + tip, centerY);
    ctx.lineTo(px - tip, centerY + wing);
    ctx.stroke();
  }

  // Road shoulder curb where road meets grass
  if (row.laneEdgeTop) {
    ctx.fillStyle = '#D9CBB0';
    ctx.fillRect(0, topY, viewW, Math.max(4, tileSize * 0.085));
    ctx.fillStyle = 'rgba(43, 36, 29, 0.35)';
    ctx.fillRect(0, topY + Math.max(4, tileSize * 0.085), viewW, 2);
  }
  if (row.laneEdgeBottom) {
    const h = Math.max(4, tileSize * 0.085);
    ctx.fillStyle = '#C6B79B';
    ctx.fillRect(0, bottomY - h, viewW, h);
    ctx.fillStyle = 'rgba(43, 36, 29, 0.32)';
    ctx.fillRect(0, bottomY - h - 2, viewW, 2);
  }

  // Lane divider lines between adjacent road lanes
  if (row.hasRoadAbove) {
    if (row.sameDirAbove) {
      // Crisp dashed cream line
      ctx.fillStyle = 'rgba(246, 241, 220, 0.78)';
      const dashW = tileSize * 0.42;
      const gapW = tileSize * 0.38;
      const step = dashW + gapW;
      const startX = -((originX % step) + step) % step;
      for (let x = startX; x < viewW; x += step) {
        ctx.fillRect(x, topY - 2, dashW, 4);
      }
    } else {
      // Double golden yellow centerline between opposing traffic directions
      ctx.fillStyle = '#F5BE3A';
      ctx.fillRect(0, topY - 4, viewW, 2.5);
      ctx.fillRect(0, topY + 1.5, viewW, 2.5);
    }
  }

  // Corridor edge curb ticks showing exact playable left/right bounds
  const edgeW = Math.max(3, tileSize * 0.06);
  ctx.fillStyle = 'rgba(246, 241, 220, 0.4)';
  ctx.fillRect(originX - edgeW - 3, topY + tileSize * 0.24, edgeW, tileSize * 0.52);
  ctx.fillRect(originX + PLAY_COLS * tileSize + 3, topY + tileSize * 0.24, edgeW, tileSize * 0.52);
}

function drawCoin(ctx: CanvasRenderingContext2D, coin: CoinItem, rowIndex: number, state: EngineState): void {
  if (coin.collected) return;
  const { tileSize } = state.layout;
  const cx = colToScreenX(coin.col + 0.5, state);
  const cy = rowToScreenY(rowIndex, state);
  const bob = state.reducedMotion ? 0 : Math.sin(state.elapsed * 4.2 + coin.phase) * (tileSize * 0.055);
  const spin = state.reducedMotion ? 1 : Math.abs(Math.cos(state.elapsed * 3.1 + coin.phase));
  const rx = Math.max(tileSize * 0.07, tileSize * 0.21 * spin);
  const ry = tileSize * 0.21;

  // Ground shadow
  ctx.fillStyle = 'rgba(27, 22, 16, 0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + tileSize * 0.21, tileSize * 0.16 * (0.65 + spin * 0.35), tileSize * 0.065, 0, 0, Math.PI * 2);
  ctx.fill();

  // Outer coin rim
  ctx.fillStyle = '#E08E0B';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, tileSize * 0.04);
  ctx.beginPath();
  ctx.ellipse(cx, cy - tileSize * 0.02 + bob, rx + (spin < 0.3 ? 1.5 : 0), ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Bright gold face
  if (spin > 0.22) {
    ctx.fillStyle = '#FFD43B';
    ctx.beginPath();
    ctx.ellipse(cx, cy - tileSize * 0.02 + bob, rx * 0.78, ry * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();

    // Vertical shine mark
    ctx.fillStyle = '#FFF6B8';
    ctx.beginPath();
    ctx.ellipse(cx - rx * 0.25, cy - tileSize * 0.06 + bob, Math.max(1.2, rx * 0.18), ry * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawVehicle(ctx: CanvasRenderingContext2D, v: Vehicle, rowIndex: number, state: EngineState): void {
  const { tileSize, viewW } = state.layout;
  const x = colToScreenX(v.x, state);
  const w = v.width * tileSize;
  if (x + w < -tileSize * 0.6 || x > viewW + tileSize * 0.6) return;

  const h =
    v.type === 'truck'
      ? tileSize * 0.74
      : v.type === 'van'
        ? tileSize * 0.68
        : tileSize * 0.62;
  const bob = state.reducedMotion ? 0 : Math.sin(state.elapsed * 16 + v.bobOffset) * 1.1;
  const centerY = rowToScreenY(rowIndex, state) + bob;
  const y = centerY - h * 0.5;
  const lw = Math.max(2.1, tileSize * 0.044);

  // Flip horizontally if driving left so front always faces direction of travel
  ctx.save();
  ctx.translate(x + w / 2, centerY);
  if (v.dir === -1) ctx.scale(-1, 1);

  const lx = -w / 2;
  const ty = -h / 2;

  // Soft headlight beam cone ahead of vehicle
  const beamGrad = ctx.createLinearGradient(w / 2, 0, w / 2 + tileSize * 0.58, 0);
  beamGrad.addColorStop(0, 'rgba(255, 244, 179, 0.34)');
  beamGrad.addColorStop(1, 'rgba(255, 244, 179, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 2, ty + h * 0.16);
  ctx.lineTo(w / 2 + tileSize * 0.56, ty - h * 0.08);
  ctx.lineTo(w / 2 + tileSize * 0.56, ty + h * 1.08);
  ctx.lineTo(w / 2 - 2, ty + h * 0.84);
  ctx.closePath();
  ctx.fill();

  // Contact shadow
  ctx.fillStyle = 'rgba(18, 22, 28, 0.42)';
  drawRoundedRect(ctx, lx + 3, ty + 6, w - 2, h, h * 0.24);
  ctx.fill();

  // Peeking cartoon rubber tires
  ctx.fillStyle = '#23262E';
  const tireW = Math.min(w * 0.16, tileSize * 0.22);
  const tireH = Math.max(5, tileSize * 0.11);
  const wheelXs =
    v.type === 'truck'
      ? [lx + w * 0.14, lx + w * 0.32, lx + w * 0.78]
      : [lx + w * 0.18, lx + w * 0.72];
  for (const wx of wheelXs) {
    drawRoundedRect(ctx, wx - tireW / 2, ty - tireH * 0.36, tireW, tireH, 3);
    ctx.fill();
    drawRoundedRect(ctx, wx - tireW / 2, ty + h - tireH * 0.64, tireW, tireH, 3);
    ctx.fill();
  }

  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;

  if (v.type === 'truck') {
    // Cargo trailer box
    const cabW = w * 0.29;
    const boxW = w - cabW - w * 0.04;
    ctx.fillStyle = v.bodyColor;
    drawRoundedRect(ctx, lx, ty, boxW, h, tileSize * 0.11);
    ctx.fill();
    ctx.stroke();

    // Decorative livery stripes on cargo roof
    ctx.fillStyle = v.stripeColor;
    ctx.fillRect(lx + boxW * 0.08, ty + h * 0.16, boxW * 0.84, h * 0.12);
    ctx.fillRect(lx + boxW * 0.08, ty + h * 0.72, boxW * 0.84, h * 0.12);

    // Subtle roof ribs
    ctx.strokeStyle = 'rgba(43, 36, 29, 0.14)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 3; i++) {
      const rx = lx + (boxW / 4) * i;
      ctx.beginPath();
      ctx.moveTo(rx, ty + 4);
      ctx.lineTo(rx, ty + h - 4);
      ctx.stroke();
    }

    // Hitch bar
    ctx.fillStyle = '#4B5563';
    ctx.fillRect(lx + boxW - 2, -h * 0.12, w * 0.08, h * 0.24);

    // Truck cab
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw;
    ctx.fillStyle = v.stripeColor;
    drawRoundedRect(ctx, lx + boxW + w * 0.04, ty + h * 0.05, cabW, h * 0.9, tileSize * 0.14);
    ctx.fill();
    ctx.stroke();

    // Cab windshield
    ctx.fillStyle = '#7CD4FF';
    drawRoundedRect(ctx, lx + boxW + w * 0.04 + cabW * 0.45, ty + h * 0.14, cabW * 0.44, h * 0.72, tileSize * 0.08);
    ctx.fill();
    ctx.stroke();

    // Glass glare
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillRect(lx + boxW + w * 0.04 + cabW * 0.52, ty + h * 0.2, cabW * 0.14, h * 0.56);
  } else if (v.type === 'van') {
    ctx.fillStyle = v.bodyColor;
    drawRoundedRect(ctx, lx, ty, w, h, tileSize * 0.16);
    ctx.fill();
    ctx.stroke();

    // Side/roof racing stripe
    ctx.fillStyle = v.stripeColor;
    drawRoundedRect(ctx, lx + w * 0.06, -h * 0.09, w * 0.62, h * 0.18, 4);
    ctx.fill();

    // Roof panel highlight
    ctx.fillStyle = v.roofColor;
    drawRoundedRect(ctx, lx + w * 0.1, ty + h * 0.12, w * 0.52, h * 0.76, tileSize * 0.09);
    ctx.fill();

    // Big front windshield
    ctx.fillStyle = '#7CD4FF';
    drawRoundedRect(ctx, lx + w * 0.68, ty + h * 0.12, w * 0.22, h * 0.76, tileSize * 0.08);
    ctx.fill();
    ctx.stroke();

    // Gloss shine
    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.fillRect(lx + w * 0.72, ty + h * 0.18, w * 0.06, h * 0.62);
  } else {
    // Sedan or Hatchback
    const r = v.type === 'hatchback' ? tileSize * 0.2 : tileSize * 0.17;
    ctx.fillStyle = v.bodyColor;
    drawRoundedRect(ctx, lx, ty, w, h, r);
    ctx.fill();
    ctx.stroke();

    // Rear window
    ctx.fillStyle = '#6FC9F7';
    drawRoundedRect(ctx, lx + w * 0.14, ty + h * 0.15, w * 0.16, h * 0.7, tileSize * 0.07);
    ctx.fill();
    ctx.stroke();

    // Front windshield
    ctx.fillStyle = '#7CD4FF';
    drawRoundedRect(ctx, lx + w * 0.57, ty + h * 0.13, w * 0.21, h * 0.74, tileSize * 0.07);
    ctx.fill();
    ctx.stroke();

    // Roof dome
    ctx.fillStyle = v.roofColor;
    drawRoundedRect(ctx, lx + w * 0.26, ty + h * 0.14, w * 0.34, h * 0.72, tileSize * 0.09);
    ctx.fill();
    ctx.stroke();

    // Crisp windshield sheen
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.moveTo(lx + w * 0.62, ty + h * 0.19);
    ctx.lineTo(lx + w * 0.7, ty + h * 0.19);
    ctx.lineTo(lx + w * 0.66, ty + h * 0.78);
    ctx.lineTo(lx + w * 0.58, ty + h * 0.78);
    ctx.closePath();
    ctx.fill();

    // Little side mirrors
    ctx.fillStyle = v.bodyColor;
    ctx.beginPath();
    ctx.arc(lx + w * 0.65, ty - 1, Math.max(2.5, tileSize * 0.055), 0, Math.PI * 2);
    ctx.arc(lx + w * 0.65, ty + h + 1, Math.max(2.5, tileSize * 0.055), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Headlights (front)
  ctx.fillStyle = '#FFF5A5';
  ctx.beginPath();
  ctx.arc(w / 2 - 2, ty + h * 0.22, Math.max(2.4, tileSize * 0.052), 0, Math.PI * 2);
  ctx.arc(w / 2 - 2, ty + h * 0.78, Math.max(2.4, tileSize * 0.052), 0, Math.PI * 2);
  ctx.fill();

  // Taillights (rear)
  ctx.fillStyle = '#EF233C';
  ctx.beginPath();
  ctx.arc(lx + 2.5, ty + h * 0.22, Math.max(2.2, tileSize * 0.044), 0, Math.PI * 2);
  ctx.arc(lx + 2.5, ty + h * 0.78, Math.max(2.2, tileSize * 0.044), 0, Math.PI * 2);
  ctx.fill();

  // Prevent unused lint warning for y
  void y;

  ctx.restore();
}

function drawChicken(ctx: CanvasRenderingContext2D, state: EngineState): void {
  const { tileSize } = state.layout;
  const p = state.player;
  const cx = colToScreenX(p.visualCol + 0.5, state);
  const groundY = rowToScreenY(p.visualRow, state);

  // Hop arc height and squash-and-stretch
  let arcLift = 0;
  let scaleX = 1;
  let scaleY = 1;
  let wingSpread = 0;

  if (p.hopping) {
    const t = Math.min(1, p.hopTime / HOP_DURATION);
    arcLift = Math.sin(t * Math.PI) * tileSize * 0.34;
    if (t < 0.25) {
      scaleX = 0.9;
      scaleY = 1.14;
    } else if (t > 0.75) {
      scaleX = 1.1;
      scaleY = 0.92;
    } else {
      scaleX = 0.95;
      scaleY = 1.07;
    }
    wingSpread = Math.sin(t * Math.PI);
  } else if (p.squash > 0) {
    const s = p.squash / 0.1;
    scaleX = 1 + s * 0.14;
    scaleY = 1 - s * 0.14;
  } else if (!p.crashed && !state.reducedMotion) {
    // Cheerful idle bob
    const bob = Math.sin(state.elapsed * 5.2);
    scaleY = 1 + bob * 0.035;
    scaleX = 1 - bob * 0.025;
  }

  // Contact shadow shrinks softly during jump
  const shadowScale = Math.max(0.58, 1 - (arcLift / (tileSize * 0.6)));
  ctx.fillStyle = 'rgba(27, 22, 16, 0.32)';
  ctx.beginPath();
  ctx.ellipse(
    cx,
    groundY + tileSize * 0.25,
    tileSize * 0.3 * shadowScale,
    tileSize * 0.13 * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.save();
  ctx.translate(cx, groundY - arcLift + tileSize * 0.04);
  if (p.crashed) {
    ctx.rotate(p.crashSpin);
    scaleX = 1.08;
    scaleY = 0.88;
  }
  ctx.scale(scaleX, scaleY);

  const r = tileSize * 0.3;
  const lw = Math.max(2.2, tileSize * 0.048);

  // Cute webbed orange feet
  const footSwing = p.hopping ? tileSize * 0.06 : 0;
  ctx.fillStyle = '#F9832B';
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.ellipse(-r * 0.38, r * 0.72 - footSwing, r * 0.22, r * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(r * 0.38, r * 0.72 + footSwing * 0.4, r * 0.22, r * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Flappy cartoon wings
  const wingTilt = 0.28 + wingSpread * 0.65;
  ctx.fillStyle = '#F7F1DF';
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;

  ctx.save();
  ctx.translate(-r * 0.78, r * 0.05);
  ctx.rotate(wingTilt);
  ctx.beginPath();
  ctx.ellipse(-r * 0.16, 0, r * 0.34, r * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(r * 0.78, r * 0.05);
  ctx.rotate(-wingTilt);
  ctx.beginPath();
  ctx.ellipse(r * 0.16, 0, r * 0.34, r * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Fluffy tail tuft when facing up
  if (p.facing === 'up') {
    ctx.fillStyle = '#FFFDF5';
    ctx.beginPath();
    ctx.arc(-r * 0.22, r * 0.56, r * 0.2, 0, Math.PI * 2);
    ctx.arc(0, r * 0.6, r * 0.24, 0, Math.PI * 2);
    ctx.arc(r * 0.22, r * 0.56, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Main plump white feathered body
  ctx.fillStyle = '#FFFDF5';
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.92, r * 0.86, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Warm cream belly shading
  ctx.fillStyle = '#F4EBD3';
  ctx.beginPath();
  ctx.ellipse(0, r * 0.24, r * 0.68, r * 0.44, 0, 0, Math.PI * 2);
  ctx.fill();

  // Soft glossy crown highlight
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.ellipse(-r * 0.22, -r * 0.36, r * 0.28, r * 0.16, -0.35, 0, Math.PI * 2);
  ctx.fill();

  // Red scalloped comb on top of the head
  ctx.fillStyle = '#E0483A';
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 0.82;
  ctx.beginPath();
  ctx.arc(-r * 0.22, -r * 0.84, r * 0.2, 0, Math.PI * 2);
  ctx.arc(0, -r * 0.92, r * 0.24, 0, Math.PI * 2);
  ctx.arc(r * 0.22, -r * 0.82, r * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Clean inner fill over internal comb seams
  ctx.beginPath();
  ctx.arc(-r * 0.22, -r * 0.84, r * 0.16, 0, Math.PI * 2);
  ctx.arc(0, -r * 0.92, r * 0.2, 0, Math.PI * 2);
  ctx.arc(r * 0.22, -r * 0.82, r * 0.14, 0, Math.PI * 2);
  ctx.fill();

  // Directional face features
  if (p.facing === 'up' && !p.crashed) {
    // Facing forward: cute peeking beak tip & eyes slightly raised on the sides
    ctx.fillStyle = '#F59E0B';
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw * 0.72;
    ctx.beginPath();
    ctx.moveTo(-r * 0.16, -r * 0.44);
    ctx.lineTo(0, -r * 0.74);
    ctx.lineTo(r * 0.16, -r * 0.44);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cute side-profile eyes peeking over
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(-r * 0.4, -r * 0.36, r * 0.1, 0, Math.PI * 2);
    ctx.arc(r * 0.4, -r * 0.36, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const faceShiftX = p.facing === 'left' ? -r * 0.24 : p.facing === 'right' ? r * 0.24 : 0;

    // Rosy cheeks
    ctx.fillStyle = 'rgba(255, 138, 138, 0.55)';
    ctx.beginPath();
    ctx.ellipse(faceShiftX - r * 0.4, r * 0.04, r * 0.15, r * 0.09, 0, 0, Math.PI * 2);
    ctx.ellipse(faceShiftX + r * 0.4, r * 0.04, r * 0.15, r * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyes (blinking or dizzy X on crash)
    if (p.crashed) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, lw * 0.85);
      ctx.lineCap = 'round';
      [-r * 0.28, r * 0.28].forEach((ex) => {
        const px = faceShiftX + ex;
        const py = -r * 0.14;
        const d = r * 0.11;
        ctx.beginPath();
        ctx.moveTo(px - d, py - d);
        ctx.lineTo(px + d, py + d);
        ctx.moveTo(px + d, py - d);
        ctx.lineTo(px - d, py + d);
        ctx.stroke();
      });
    } else if (p.blinking) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = lw * 0.8;
      ctx.lineCap = 'round';
      [-r * 0.28, r * 0.28].forEach((ex) => {
        ctx.beginPath();
        ctx.moveTo(faceShiftX + ex - r * 0.1, -r * 0.14);
        ctx.lineTo(faceShiftX + ex + r * 0.1, -r * 0.14);
        ctx.stroke();
      });
    } else {
      [-r * 0.28, r * 0.28].forEach((ex) => {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(faceShiftX + ex, -r * 0.16, r * 0.125, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(faceShiftX + ex - r * 0.035, -r * 0.2, r * 0.048, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Little red wattle below beak
    ctx.fillStyle = '#E0483A';
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw * 0.65;
    ctx.beginPath();
    ctx.ellipse(faceShiftX, r * 0.24, r * 0.12, r * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Sunny golden-orange beak
    ctx.fillStyle = '#FFA41B';
    ctx.lineWidth = lw * 0.72;
    ctx.beginPath();
    if (p.facing === 'left') {
      ctx.moveTo(faceShiftX - r * 0.05, -r * 0.04);
      ctx.lineTo(faceShiftX - r * 0.56, r * 0.08);
      ctx.lineTo(faceShiftX - r * 0.05, r * 0.2);
    } else if (p.facing === 'right') {
      ctx.moveTo(faceShiftX + r * 0.05, -r * 0.04);
      ctx.lineTo(faceShiftX + r * 0.56, r * 0.08);
      ctx.lineTo(faceShiftX + r * 0.05, r * 0.2);
    } else {
      ctx.moveTo(-r * 0.22, -r * 0.02);
      ctx.lineTo(r * 0.22, -r * 0.02);
      ctx.lineTo(0, r * 0.25);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawParticles(ctx: CanvasRenderingContext2D, state: EngineState): void {
  const { tileSize } = state.layout;
  for (const pt of state.particles) {
    const px = colToScreenX(pt.x, state);
    const py = rowToScreenY(pt.y, state);
    const alpha = Math.max(0, 1 - pt.life / pt.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(px, py);
    ctx.rotate(pt.rot);

    if (pt.kind === 'feather') {
      ctx.fillStyle = pt.color;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, pt.size * tileSize * 0.12, pt.size * tileSize * 0.055, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (pt.kind === 'spark') {
      ctx.fillStyle = pt.color;
      const s = pt.size * tileSize * 0.11;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.35, -s * 0.35);
      ctx.lineTo(s, 0);
      ctx.lineTo(s * 0.35, s * 0.35);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.35, s * 0.35);
      ctx.lineTo(-s, 0);
      ctx.lineTo(-s * 0.35, -s * 0.35);
      ctx.closePath();
      ctx.fill();
    } else if (pt.kind === 'ring') {
      ctx.strokeStyle = pt.color;
      ctx.lineWidth = 3;
      const r = tileSize * (0.15 + (pt.life / pt.maxLife) * 0.55);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(0, 0, pt.size * tileSize * 0.08 * (1 + pt.life), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}

function drawFloatingTexts(ctx: CanvasRenderingContext2D, state: EngineState): void {
  const { tileSize } = state.layout;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(Math.max(16, tileSize * 0.34))}px Fredoka, sans-serif`;

  for (const ft of state.floatingTexts) {
    const px = colToScreenX(ft.x, state);
    const py = rowToScreenY(ft.y, state);
    const alpha = Math.max(0, 1 - ft.life / ft.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK;
    ctx.strokeText(ft.text, px, py);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, px, py);
    ctx.restore();
  }
}

function drawButterflies(ctx: CanvasRenderingContext2D, state: EngineState): void {
  if (state.reducedMotion) return;
  const { tileSize, viewW, viewH } = state.layout;
  for (const b of state.butterflies) {
    const px = colToScreenX(b.x, state);
    const py = rowToScreenY(b.y, state);
    if (px < -30 || px > viewW + 30 || py < -30 || py > viewH + 30) continue;
    const flap = Math.abs(Math.sin(state.elapsed * 12 + b.phase));
    const wingW = Math.max(2, tileSize * 0.1 * flap);
    const wingH = tileSize * 0.085;
    ctx.save();
    ctx.translate(px, py);
    ctx.fillStyle = b.color;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(-wingW * 0.7, 0, wingW, wingH, -0.3, 0, Math.PI * 2);
    ctx.ellipse(wingW * 0.7, 0, wingW, wingH, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function spawnDustBurst(state: EngineState, x: number, y: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const angle = randRange(0, Math.PI * 2);
    const speed = randRange(0.4, 1.4);
    state.particles.push({
      x,
      y: y - 0.16,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.5,
      size: randRange(0.65, 1.15),
      life: 0,
      maxLife: randRange(0.22, 0.36),
      color: 'rgba(255, 248, 224, 0.9)',
      kind: 'dust',
      rot: 0,
      vrot: 0,
    });
  }
}

function spawnCoinBurst(state: EngineState, x: number, y: number): void {
  for (let i = 0; i < 8; i++) {
    const angle = (Math.PI * 2 * i) / 8 + randRange(-0.2, 0.2);
    const speed = randRange(1.2, 2.5);
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: randRange(0.9, 1.4),
      life: 0,
      maxLife: randRange(0.28, 0.45),
      color: i % 2 === 0 ? '#FFE159' : '#FFFDF4',
      kind: 'spark',
      rot: Math.random() * Math.PI,
      vrot: randRange(-6, 6),
    });
  }
  state.floatingTexts.push({
    x,
    y: y + 0.28,
    vy: 1.5,
    text: `+${COIN_SCORE_VALUE}`,
    color: '#FFD43B',
    life: 0,
    maxLife: 0.72,
  });
}

function spawnCrashFeathers(state: EngineState, x: number, y: number): void {
  state.particles.push({
    x,
    y,
    vx: 0,
    vy: 0,
    size: 1,
    life: 0,
    maxLife: 0.42,
    color: '#FFFDF4',
    kind: 'ring',
    rot: 0,
    vrot: 0,
  });

  for (let i = 0; i < 16; i++) {
    const angle = randRange(0, Math.PI * 2);
    const speed = randRange(1.4, 3.8);
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed + 0.6,
      size: randRange(0.9, 1.5),
      life: 0,
      maxLife: randRange(0.55, 0.95),
      color: i % 5 === 0 ? '#E0483A' : i % 3 === 0 ? '#FFF3C4' : '#FFFDF5',
      kind: 'feather',
      rot: Math.random() * Math.PI * 2,
      vrot: randRange(-9, 9),
    });
  }
}

function renderWorld(ctx: CanvasRenderingContext2D, state: EngineState): void {
  const { viewW, viewH, tileSize } = state.layout;

  // Fill background meadow fallback
  ctx.fillStyle = '#6CB743';
  ctx.fillRect(0, 0, viewW, viewH);

  ctx.save();

  // Subtle screen shake on crash impact
  if (state.shakeTime > 0 && !state.reducedMotion) {
    const mag = state.shakeIntensity * (state.shakeTime / 0.32);
    ctx.translate(randRange(-mag, mag), randRange(-mag, mag));
  }

  // Visible row range
  const topRow = Math.ceil(state.cameraRow + state.layout.anchorY / tileSize) + 2;
  const bottomRow = Math.floor(state.cameraRow - (viewH - state.layout.anchorY) / tileSize) - 2;

  // Pass 1: Ground backgrounds (roads & grass)
  for (let r = topRow; r >= bottomRow; r--) {
    const row = state.rows.get(r);
    if (!row) continue;
    if (row.kind === 'grass') {
      drawGrassBackground(ctx, row, state);
    } else {
      drawRoadBackground(ctx, row, state);
    }
  }

  // Pass 2: Entities sorted top-to-bottom so taller trees & chicken overlap naturally
  const playerRowKey = Math.round(state.player.visualRow);
  let chickenDrawn = false;

  for (let r = topRow; r >= bottomRow; r--) {
    const row = state.rows.get(r);
    if (!row) continue;

    // Coins on this row
    for (const coin of row.coins) {
      drawCoin(ctx, coin, r, state);
    }

    if (row.kind === 'grass') {
      const cy = rowToScreenY(r, state);
      // Flanking side scenery trees
      for (const tx of row.sideTreesLeft) {
        drawTree(ctx, colToScreenX(tx, state), cy, tileSize, 1.05, 0.7);
      }
      for (const tx of row.sideTreesRight) {
        drawTree(ctx, colToScreenX(tx, state), cy, tileSize, 1.05, 0.3);
      }
      // Obstacles inside playable lane corridor
      for (const obs of row.obstacles) {
        const ox = colToScreenX(obs.col + 0.5, state);
        if (obs.kind === 'tree') {
          drawTree(ctx, ox, cy, tileSize, obs.scale, obs.shade);
        } else if (obs.kind === 'bush') {
          drawBush(ctx, ox, cy, tileSize, obs.scale, obs.shade);
        } else {
          drawHayBale(ctx, ox, cy, tileSize, obs.scale);
        }
      }
    } else {
      for (const v of row.vehicles) {
        drawVehicle(ctx, v, r, state);
      }
    }

    if (!chickenDrawn && r <= playerRowKey) {
      drawChicken(ctx, state);
      chickenDrawn = true;
    }
  }

  if (!chickenDrawn) {
    drawChicken(ctx, state);
  }

  drawButterflies(ctx, state);
  drawParticles(ctx, state);
  drawFloatingTexts(ctx, state);

  ctx.restore();
}

// ============================================================================
// Decorative Inline SVG Chicken Mascot (Title Crest)
// ============================================================================

function ChickenMascotIcon({ className = 'w-16 h-16' }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 96" className={className} aria-hidden="true">
      {/* Comb */}
      <circle cx="38" cy="22" r="8" fill="#E0483A" stroke="#2B241D" strokeWidth="4" />
      <circle cx="48" cy="18" r="10" fill="#E0483A" stroke="#2B241D" strokeWidth="4" />
      <circle cx="58" cy="22" r="8" fill="#E0483A" stroke="#2B241D" strokeWidth="4" />
      <circle cx="38" cy="22" r="6" fill="#E0483A" />
      <circle cx="48" cy="18" r="8" fill="#E0483A" />
      <circle cx="58" cy="22" r="6" fill="#E0483A" />
      {/* Feet */}
      <ellipse cx="36" cy="80" rx="9" ry="5" fill="#F9832B" stroke="#2B241D" strokeWidth="4" />
      <ellipse cx="60" cy="80" rx="9" ry="5" fill="#F9832B" stroke="#2B241D" strokeWidth="4" />
      {/* Wings */}
      <ellipse cx="20" cy="54" rx="10" ry="7" transform="rotate(-18 20 54)" fill="#F7F1DF" stroke="#2B241D" strokeWidth="4" />
      <ellipse cx="76" cy="54" rx="10" ry="7" transform="rotate(18 76 54)" fill="#F7F1DF" stroke="#2B241D" strokeWidth="4" />
      {/* Body */}
      <ellipse cx="48" cy="52" rx="28" ry="26" fill="#FFFDF5" stroke="#2B241D" strokeWidth="4.5" />
      <ellipse cx="48" cy="60" rx="20" ry="13" fill="#F4EBD3" />
      <ellipse cx="38" cy="39" rx="9" ry="5" transform="rotate(-22 38 39)" fill="#FFFFFF" />
      {/* Cheeks */}
      <ellipse cx="34" cy="54" rx="5.5" ry="3.2" fill="#FF8A8A" opacity="0.65" />
      <ellipse cx="62" cy="54" rx="5.5" ry="3.2" fill="#FF8A8A" opacity="0.65" />
      {/* Eyes */}
      <circle cx="38" cy="46" r="4.5" fill="#2B241D" />
      <circle cx="36.5" cy="44.2" r="1.7" fill="#FFFFFF" />
      <circle cx="58" cy="46" r="4.5" fill="#2B241D" />
      <circle cx="56.5" cy="44.2" r="1.7" fill="#FFFFFF" />
      {/* Wattle & Beak */}
      <ellipse cx="48" cy="60" rx="4.5" ry="6" fill="#E0483A" stroke="#2B241D" strokeWidth="3.2" />
      <polygon points="40,51 56,51 48,61" fill="#FFA41B" stroke="#2B241D" strokeWidth="3.5" strokeLinejoin="round" />
    </svg>
  );
}

// ============================================================================
// Main Game Component
// ============================================================================

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const engineRef = useRef<EngineState | null>(null);

  // Gesture tracking for mobile swipe/tap directly on canvas
  const gestureRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    swiped: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startTime: 0,
    swiped: false,
  });

  // Track pressed D-pad button for visual tactile feedback
  const [pressedDir, setPressedDir] = useState<Direction | null>(null);

  // Lightweight React HUD snapshot
  const [hud, setHud] = useState<HudSnapshot>(() => {
    const saved = loadSaveData();
    return {
      phase: 'MENU',
      score: 0,
      bestScore: saved.bestScore,
      coins: 0,
      totalCoins: saved.totalCoins,
      newRecord: false,
      muted: saved.muted,
      speedStage: 1,
    };
  });

  const getSound = useCallback((): SoundEngine => {
    if (!soundRef.current) {
      soundRef.current = new SoundEngine();
      soundRef.current.muted = hud.muted;
    }
    return soundRef.current;
  }, [hud.muted]);

  const syncHud = useCallback((state: EngineState, force = false) => {
    const speedStage = getSpeedStage(state.maxRow);
    const key = `${state.phase}|${state.score}|${state.bestScore}|${state.coins}|${state.totalCoins}|${state.newRecord}|${state.muted}|${speedStage}`;
    if (!force && key === state.lastSnapshotKey) return;
    state.lastSnapshotKey = key;
    setHud({
      phase: state.phase,
      score: state.score,
      bestScore: state.bestScore,
      coins: state.coins,
      totalCoins: state.totalCoins,
      newRecord: state.newRecord,
      muted: state.muted,
      speedStage,
    });
  }, []);

  const executeHop = useCallback(
    (dir: Direction) => {
      const state = engineRef.current;
      if (!state || state.phase !== 'PLAYING' || state.player.crashed) return;

      const p = state.player;
      // Input buffering: if mid-hop, queue the next tap so rapid playing feels instant
      if (p.hopping) {
        if (p.hopTime / HOP_DURATION >= 0.35) {
          p.queuedDir = dir;
        }
        return;
      }

      p.facing = dir;

      let targetCol = p.col;
      let targetRow = p.row;
      if (dir === 'up') targetRow += 1;
      if (dir === 'down') targetRow -= 1;
      if (dir === 'left') targetCol -= 1;
      if (dir === 'right') targetCol += 1;

      // Keep inside fenced playable corridor
      if (targetCol < 0 || targetCol >= PLAY_COLS) return;
      // Keep from wandering off the bottom edge
      const minAllowedRow = Math.max(-1, state.maxRow - 3);
      if (targetRow < minAllowedRow) return;

      // Check solid obstacle on target grass row
      const targetRowData = state.rows.get(targetRow);
      if (targetRowData && targetRowData.kind === 'grass' && targetRowData.blockedCols.has(targetCol)) {
        // Play cute tiny bump dust so input feels acknowledged
        p.squash = 0.08;
        spawnDustBurst(state, p.col + 0.5, p.row, 2);
        return;
      }

      // Launch hop
      p.fromCol = p.col;
      p.fromRow = p.row;
      p.col = targetCol;
      p.row = targetRow;
      p.hopping = true;
      p.hopTime = 0;

      spawnDustBurst(state, p.fromCol + 0.5, p.fromRow, 4);
      getSound().playHop();

      // Generate ahead seamlessly
      while (state.highestGeneratedRow < state.player.row + 22) {
        generateNextRow(state);
      }

      // Clean up far-behind rows to keep memory ultra light on endless runs
      const pruneBelow = Math.min(-4, state.player.row - 10);
      for (const key of state.rows.keys()) {
        if (key < pruneBelow) {
          state.rows.delete(key);
        }
      }

      // Award forward crossing progress
      if (p.row > state.maxRow) {
        const gained = p.row - state.maxRow;
        state.maxRow = p.row;
        state.score += gained;
        if (state.score > state.bestScore) {
          state.bestScore = state.score;
          if (state.runStartBest > 0 && !state.recordPlayed) {
            state.newRecord = true;
            state.recordPlayed = true;
            getSound().playRecord();
          } else if (state.runStartBest === 0) {
            state.newRecord = true;
          }
          persistSaveData({
            bestScore: state.bestScore,
            totalCoins: state.totalCoins,
            muted: state.muted,
          });
        }
        syncHud(state);
      }
    },
    [getSound, syncHud]
  );

  const checkCoinPickup = useCallback(
    (state: EngineState) => {
      const rowData = state.rows.get(state.player.row);
      if (!rowData) return;
      for (const coin of rowData.coins) {
        if (coin.collected) continue;
        if (coin.col === state.player.col) {
          coin.collected = true;
          state.coins += 1;
          state.totalCoins += 1;
          state.score += COIN_SCORE_VALUE;
          if (state.score > state.bestScore) {
            state.bestScore = state.score;
            if (state.runStartBest > 0 && !state.recordPlayed) {
              state.newRecord = true;
              state.recordPlayed = true;
              getSound().playRecord();
            } else if (state.runStartBest === 0) {
              state.newRecord = true;
            }
          }
          persistSaveData({
            bestScore: state.bestScore,
            totalCoins: state.totalCoins,
            muted: state.muted,
          });
          spawnCoinBurst(state, coin.col + 0.5, state.player.row);
          getSound().playCoin();
          syncHud(state);
        }
      }
    },
    [getSound, syncHud]
  );

  const triggerCrash = useCallback(
    (state: EngineState, pushDir: 1 | -1) => {
      if (state.player.crashed) return;
      state.player.crashed = true;
      state.player.hopping = false;
      state.player.queuedDir = null;
      state.player.crashTime = 0;
      state.player.crashPushX = pushDir * 0.4;
      state.shakeTime = 0.32;
      state.shakeIntensity = 9;
      spawnCrashFeathers(state, state.player.visualCol + 0.5, state.player.visualRow);
      getSound().playCrash();
      persistSaveData({
        bestScore: state.bestScore,
        totalCoins: state.totalCoins,
        muted: state.muted,
      });
      // Slight comical pause so player sees feather burst before card pops up
      state.phase = 'GAME_OVER';
      syncHud(state, true);
    },
    [getSound, syncHud]
  );

  const updateSimulation = useCallback(
    (state: EngineState, rawDt: number) => {
      const dt = Math.min(0.05, Math.max(0, rawDt));
      if (state.phase === 'PAUSED') return;

      state.elapsed += dt;

      if (state.shakeTime > 0) {
        state.shakeTime = Math.max(0, state.shakeTime - dt);
      }

      // Player blink timer
      const p = state.player;
      if (!p.crashed) {
        p.blinkTimer -= dt;
        if (p.blinkTimer <= 0) {
          if (p.blinking) {
            p.blinking = false;
            p.blinkTimer = randRange(2.1, 4.2);
          } else {
            p.blinking = true;
            p.blinkTimer = 0.13;
          }
        }
      }

      if (p.squash > 0) {
        p.squash = Math.max(0, p.squash - dt);
      }

      // Animate player hop interpolation
      if (p.hopping && state.phase === 'PLAYING') {
        p.hopTime += dt;
        const t = Math.min(1, p.hopTime / HOP_DURATION);
        // Snappy ease-out curve
        const ease = 1 - Math.pow(1 - t, 2);
        p.visualCol = p.fromCol + (p.col - p.fromCol) * ease;
        p.visualRow = p.fromRow + (p.row - p.fromRow) * ease;
        if (t >= 1) {
          p.hopping = false;
          p.visualCol = p.col;
          p.visualRow = p.row;
          p.squash = 0.095;
          spawnDustBurst(state, p.col + 0.5, p.row, 3);
          checkCoinPickup(state);
          if (p.queuedDir) {
            const nextDir = p.queuedDir;
            p.queuedDir = null;
            executeHop(nextDir);
          }
        }
      } else if (p.crashed) {
        p.crashTime += dt;
        p.crashSpin = Math.sin(Math.min(1, p.crashTime / 0.25) * Math.PI * 0.5) * (p.crashPushX >= 0 ? 1.25 : -1.25);
        p.visualCol += p.crashPushX * Math.max(0, 1 - p.crashTime * 4) * dt * 3;
      }

      // Smoothly ease camera forward to keep clear view ahead
      const lookAhead = state.phase === 'MENU' ? 2.4 : 0;
      const targetCameraRow = state.phase === 'MENU' ? lookAhead : Math.max(0.2, p.visualRow);
      state.cameraRow += (targetCameraRow - state.cameraRow) * Math.min(1, dt * 8.5);

      // Move traffic on all active road rows (keeps flowing live behind Menu & Game Over!)
      const minSpawnX = Math.min(-8.5, state.layout.minVisibleCol - 3.6);
      const maxSpawnX = Math.max(PLAY_COLS + 8.5, state.layout.maxVisibleCol + 3.6);
      const pCenterX = p.visualCol + 0.5;
      const pHalfW = 0.22; // forgiving inner hitbox width
      const pHalfRow = 0.25;

      for (const row of state.rows.values()) {
        if (row.kind !== 'road') continue;

        for (const v of row.vehicles) {
          v.x += row.baseSpeed * v.dir * dt;

          // Subtle playful horn when a car passes right by the player
          if (
            state.phase === 'PLAYING' &&
            !p.crashed &&
            !v.honked &&
            Math.abs(row.index - p.visualRow) < 0.7 &&
            state.elapsed - state.lastHornTime > 4.5
          ) {
            const vFront = v.dir === 1 ? v.x + v.width : v.x;
            const dist = Math.abs(vFront - pCenterX);
            if (dist < 1.1 && Math.random() < 0.25) {
              v.honked = true;
              state.lastHornTime = state.elapsed;
              getSound().playHorn();
            }
          }

          // Check collision during active play
          if (state.phase === 'PLAYING' && !p.crashed) {
            if (Math.abs(p.visualRow - row.index) <= pHalfRow + 0.23) {
              const vLeft = v.x + 0.1; // slightly forgiving bumper inset
              const vRight = v.x + v.width - 0.1;
              if (pCenterX + pHalfW > vLeft && pCenterX - pHalfW < vRight) {
                triggerCrash(state, v.dir);
              }
            }
          }
        }

        // Remove vehicles far off-screen and spawn new ones preserving guaranteed passable spacing
        if (row.dir === 1) {
          row.vehicles = row.vehicles.filter((v) => v.x < maxSpawnX + 2);
          let leftMostX = Infinity;
          for (const v of row.vehicles) {
            if (v.x < leftMostX) leftMostX = v.x;
          }
          if (leftMostX > minSpawnX + 1.5 || !Number.isFinite(leftMostX)) {
            const nextGap = randRange(row.spawnMinGap, row.spawnMaxGap);
            const newType = pick(row.vehicleTypePool);
            const newWidth = vehicleWidthForType(newType);
            const anchor = Number.isFinite(leftMostX) ? leftMostX : maxSpawnX;
            const spawnX = Math.min(minSpawnX, anchor - nextGap - newWidth);
            const v = createVehicle(state, row, spawnX);
            v.type = newType;
            v.width = newWidth;
            const pal = pickVehiclePalette(newType);
            v.bodyColor = pal.body;
            v.roofColor = pal.roof;
            v.stripeColor = pal.stripe;
            row.vehicles.push(v);
          }
        } else {
          row.vehicles = row.vehicles.filter((v) => v.x + v.width > minSpawnX - 2);
          let rightMostEnd = -Infinity;
          for (const v of row.vehicles) {
            if (v.x + v.width > rightMostEnd) rightMostEnd = v.x + v.width;
          }
          if (rightMostEnd < maxSpawnX - 1.5 || !Number.isFinite(rightMostEnd)) {
            const nextGap = randRange(row.spawnMinGap, row.spawnMaxGap);
            const anchor = Number.isFinite(rightMostEnd) ? rightMostEnd : minSpawnX;
            const spawnX = Math.max(maxSpawnX - 0.5, anchor + nextGap);
            row.vehicles.push(createVehicle(state, row, spawnX));
          }
        }
      }

      // Update butterflies
      for (const b of state.butterflies) {
        b.x += b.vx * dt;
        b.y += (b.vy + Math.sin(state.elapsed * 2 + b.phase) * 0.25) * dt;
        if (b.x < -1.5 || b.x > PLAY_COLS + 1.5) b.vx *= -1;
        if (b.y < state.cameraRow - 3 || b.y > state.cameraRow + 12) {
          b.y = state.cameraRow + randRange(1, 9);
          b.x = randRange(0.2, PLAY_COLS - 0.2);
        }
      }

      // Update particles
      for (let i = state.particles.length - 1; i >= 0; i--) {
        const pt = state.particles[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          state.particles.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.rot += pt.vrot * dt;
        if (pt.kind === 'feather') {
          pt.vy -= 2.4 * dt;
          pt.vx *= 0.96;
        }
      }

      // Update floating score texts
      for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
        const ft = state.floatingTexts[i];
        ft.life += dt;
        if (ft.life >= ft.maxLife) {
          state.floatingTexts.splice(i, 1);
          continue;
        }
        ft.y += ft.vy * dt;
      }
    },
    [checkCoinPickup, executeHop, getSound, triggerCrash]
  );

  // ============================================================================
  // Lifecycle & Resize Handling
  // ============================================================================

  const updateCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    const state = engineRef.current;
    if (!canvas || !state) return;

    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const isMobile = viewW < 768;

    // Chunky, super-readable tile size tailored for Android phones & desktop
    const tileSize = Math.min(72, Math.max(46, Math.floor((viewW - (isMobile ? 22 : 120)) / PLAY_COLS)));
    const originX = (viewW - PLAY_COLS * tileSize) / 2;

    // Anchor the chicken cleanly above the mobile D-pad & well below the top HUD
    const topHudReserve = isMobile ? 74 : 76;
    const bottomPadReserve = isMobile ? Math.min(204, Math.max(176, viewH * 0.245)) : 38;
    const playableH = Math.max(240, viewH - topHudReserve - bottomPadReserve);
    const anchorY = isMobile ? topHudReserve + playableH * 0.78 : viewH * 0.72;

    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    canvas.style.width = `${viewW}px`;
    canvas.style.height = `${viewH}px`;

    state.layout = {
      viewW,
      viewH,
      dpr,
      tileSize,
      originX,
      isMobile,
      anchorY,
      minVisibleCol: -originX / tileSize - 1,
      maxVisibleCol: PLAY_COLS + originX / tileSize + 1,
    };
  }, []);

  useEffect(() => {
    const saved = loadSaveData();
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const sound = new SoundEngine();
    sound.muted = saved.muted;
    soundRef.current = sound;

    const engine: EngineState = {
      phase: 'MENU',
      rows: new Map(),
      highestGeneratedRow: -1,
      lastOpenCol: START_COL,
      consecutiveRoads: 0,
      consecutiveGrass: 0,
      lastRoadDir: 1,
      player: createInitialPlayer(),
      cameraRow: 2.2,
      maxRow: 0,
      score: 0,
      coins: 0,
      bestScore: saved.bestScore,
      totalCoins: saved.totalCoins,
      runStartBest: saved.bestScore,
      newRecord: false,
      recordPlayed: false,
      muted: saved.muted,
      elapsed: 0,
      shakeTime: 0,
      shakeIntensity: 0,
      nextVehicleId: 1,
      lastHornTime: -10,
      particles: [],
      floatingTexts: [],
      butterflies: [],
      reducedMotion,
      layout: {
        viewW: window.innerWidth,
        viewH: window.innerHeight,
        dpr: Math.min(2.5, window.devicePixelRatio || 1),
        tileSize: 54,
        originX: 0,
        isMobile: window.innerWidth < 768,
        anchorY: window.innerHeight * 0.65,
        minVisibleCol: -2,
        maxVisibleCol: PLAY_COLS + 2,
      },
      lastSnapshotKey: '',
    };

    engineRef.current = engine;
    seedWorld(engine);
    updateCanvasSize();
    syncHud(engine, true);

    const onResize = () => updateCanvasSize();
    window.addEventListener('resize', onResize);

    const ctx = canvasRef.current?.getContext('2d');
    lastFrameRef.current = performance.now();

    const loop = (now: number) => {
      const dt = (now - lastFrameRef.current) / 1000;
      lastFrameRef.current = now;
      if (engineRef.current && ctx) {
        updateSimulation(engineRef.current, dt);
        ctx.save();
        ctx.setTransform(engineRef.current.layout.dpr, 0, 0, engineRef.current.layout.dpr, 0, 0);
        renderWorld(ctx, engineRef.current);
        ctx.restore();
      }
      rafRef.current = window.requestAnimationFrame(loop);
    };
    rafRef.current = window.requestAnimationFrame(loop);

    return () => {
      window.removeEventListener('resize', onResize);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [syncHud, updateCanvasSize, updateSimulation]);

  // ============================================================================
  // Game Actions
  // ============================================================================

  const startGame = useCallback(() => {
    const state = engineRef.current;
    if (!state) return;
    getSound().unlock();
    getSound().playClick();

    state.player = createInitialPlayer();
    state.maxRow = 0;
    state.score = 0;
    state.coins = 0;
    state.runStartBest = state.bestScore;
    state.newRecord = false;
    state.recordPlayed = false;
    state.cameraRow = 0.2;
    state.shakeTime = 0;
    seedWorld(state);
    state.phase = 'PLAYING';
    syncHud(state, true);
  }, [getSound, syncHud]);

  const togglePause = useCallback(() => {
    const state = engineRef.current;
    if (!state) return;
    getSound().unlock();
    getSound().playClick();
    if (state.phase === 'PLAYING') {
      state.phase = 'PAUSED';
    } else if (state.phase === 'PAUSED') {
      state.phase = 'PLAYING';
      lastFrameRef.current = performance.now();
    }
    syncHud(state, true);
  }, [getSound, syncHud]);

  const goHome = useCallback(() => {
    const state = engineRef.current;
    if (!state) return;
    getSound().unlock();
    getSound().playClick();
    state.player = createInitialPlayer();
    state.maxRow = 0;
    state.score = 0;
    state.coins = 0;
    state.newRecord = false;
    state.cameraRow = 2.2;
    seedWorld(state);
    state.phase = 'MENU';
    syncHud(state, true);
  }, [getSound, syncHud]);

  const toggleMute = useCallback(() => {
    const state = engineRef.current;
    if (!state) return;
    state.muted = !state.muted;
    const sound = getSound();
    sound.muted = state.muted;
    if (!state.muted) {
      sound.unlock();
      sound.playClick();
    }
    persistSaveData({
      bestScore: state.bestScore,
      totalCoins: state.totalCoins,
      muted: state.muted,
    });
    syncHud(state, true);
  }, [getSound, syncHud]);

  // Keyboard support for desktop testing & play
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const state = engineRef.current;
      if (!state) return;

      const key = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
        e.preventDefault();
      }

      if (key === 'm') {
        toggleMute();
        return;
      }

      if (key === 'p' || key === 'escape') {
        if (state.phase === 'PLAYING' || state.phase === 'PAUSED') {
          togglePause();
        }
        return;
      }

      if (state.phase === 'MENU' && (key === ' ' || key === 'enter')) {
        startGame();
        return;
      }

      if (state.phase === 'GAME_OVER' && (key === ' ' || key === 'enter' || key === 'r')) {
        startGame();
        return;
      }

      if (state.phase !== 'PLAYING') return;

      getSound().unlock();
      if (key === 'arrowup' || key === 'w' || key === ' ') {
        setPressedDir('up');
        executeHop('up');
      } else if (key === 'arrowdown' || key === 's') {
        setPressedDir('down');
        executeHop('down');
      } else if (key === 'arrowleft' || key === 'a') {
        setPressedDir('left');
        executeHop('left');
      } else if (key === 'arrowright' || key === 'd') {
        setPressedDir('right');
        executeHop('right');
      }
    };

    const onKeyUp = () => setPressedDir(null);

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [executeHop, getSound, startGame, toggleMute, togglePause]);

  // Direct Swipe & Tap Gesture Handlers on Canvas
  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const state = engineRef.current;
      if (!state || state.phase !== 'PLAYING') return;
      getSound().unlock();
      gestureRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        swiped: false,
      };
    },
    [getSound]
  );

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g.active || g.swiped || e.pointerId !== g.pointerId) return;

      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      const dist = Math.hypot(dx, dy);
      if (dist >= 22) {
        g.swiped = true;
        if (Math.abs(dx) > Math.abs(dy)) {
          executeHop(dx > 0 ? 'right' : 'left');
        } else {
          executeHop(dy > 0 ? 'down' : 'up');
        }
      }
    },
    [executeHop]
  );

  const handleStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g.active || e.pointerId !== g.pointerId) return;
      const elapsed = performance.now() - g.startTime;
      g.active = false;
      if (!g.swiped && elapsed < 420) {
        executeHop('up');
      }
    },
    [executeHop]
  );

  const handleStagePointerCancel = useCallback(() => {
    gestureRef.current.active = false;
    gestureRef.current.swiped = false;
  }, []);

  // Zero-delay D-pad button handlers
  const handleDpadDown = useCallback(
    (dir: Direction) => (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      getSound().unlock();
      setPressedDir(dir);
      executeHop(dir);
    },
    [executeHop, getSound]
  );

  const handleDpadUp = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setPressedDir(null);
  }, []);

  return (
    <div
      className="fixed inset-0 w-full h-[100dvh] overflow-hidden select-none bg-[#6CB743]"
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerCancel}
    >
      {/* Full-viewport High-DPI Cartoon Countryside Canvas */}
      <canvas ref={canvasRef} className="block w-full h-full touch-none" />

      {/* Top Unobtrusive HUD */}
      {hud.phase !== 'MENU' && (
        <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex items-start justify-between gap-2 px-3 pt-safe pl-safe pr-safe">
          {/* Score & Coins Counters (clean unboxed tabular numerals) */}
          <div className="flex flex-col items-start leading-none">
            <div className="flex items-baseline gap-2">
              <span className="hud-score-text text-[2.25rem] sm:text-[2.6rem] font-bold tracking-tight tabular-nums">
                {hud.score}
              </span>
              {hud.newRecord && hud.phase === 'PLAYING' && (
                <span className="hud-score-text text-xs sm:text-sm font-bold text-[#FFE159]">
                  New Best
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-3 text-[13px] font-extrabold text-[#FFFDF5] drop-shadow-[0_1.5px_0_#2B241D]">
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Trophy className="w-3.5 h-3.5 text-[#FFD43B]" strokeWidth={2.6} />
                {hud.bestScore}
              </span>
              <span aria-hidden="true" className="opacity-70">·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Coins className="w-3.5 h-3.5 text-[#FFD43B]" strokeWidth={2.6} />
                {hud.coins}
              </span>
            </div>
          </div>

          {/* Mute & Pause Triggers (>= 44x44px hitboxes) */}
          <div className="pointer-events-auto flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={toggleMute}
              aria-label={hud.muted ? 'Unmute sound' : 'Mute sound'}
              className="game-hud-icon-btn w-11 h-11 rounded-2xl flex items-center justify-center cursor-pointer"
            >
              {hud.muted ? (
                <VolumeX className="w-5 h-5" strokeWidth={2.6} />
              ) : (
                <Volume2 className="w-5 h-5" strokeWidth={2.6} />
              )}
            </button>
            {(hud.phase === 'PLAYING' || hud.phase === 'PAUSED') && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={togglePause}
                aria-label={hud.phase === 'PAUSED' ? 'Resume game' : 'Pause game'}
                className="game-hud-icon-btn w-11 h-11 rounded-2xl flex items-center justify-center cursor-pointer"
              >
                {hud.phase === 'PAUSED' ? (
                  <Play className="w-5 h-5 ml-0.5" fill="currentColor" strokeWidth={2.4} />
                ) : (
                  <Pause className="w-5 h-5" fill="currentColor" strokeWidth={2.4} />
                )}
              </button>
            )}
          </div>
        </header>
      )}

      {/* Subtle Sound Button on Title Screen */}
      {hud.phase === 'MENU' && (
        <div className="fixed top-0 right-0 z-30 pt-safe pr-safe">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={toggleMute}
            aria-label={hud.muted ? 'Unmute sound' : 'Mute sound'}
            className="game-hud-icon-btn w-11 h-11 rounded-2xl flex items-center justify-center cursor-pointer"
          >
            {hud.muted ? (
              <VolumeX className="w-5 h-5" strokeWidth={2.6} />
            ) : (
              <Volume2 className="w-5 h-5" strokeWidth={2.6} />
            )}
          </button>
        </div>
      )}

      {/* Title Screen Overlay */}
      {hud.phase === 'MENU' && (
        <div
          className="fixed inset-0 z-20 flex flex-col items-center justify-between px-6 pt-safe pb-safe bg-gradient-to-b from-[#3E4552]/20 via-transparent to-[#2B241D]/30"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex-1 flex flex-col items-center justify-center text-center max-w-md w-full -mt-6">
            <div className="animate-gentle-bob mb-3 drop-shadow-[0_8px_16px_rgba(43,36,29,0.35)]">
              <ChickenMascotIcon className="w-24 h-24 sm:w-28 sm:h-28" />
            </div>

            <h1 className="title-banner-text text-[2.7rem] sm:text-[3.5rem] font-bold leading-[0.98] tracking-tight text-balance">
              Chicken Road
              <span className="block text-[#FFE159] mt-0.5">Adventure</span>
            </h1>

            {(hud.bestScore > 0 || hud.totalCoins > 0) && (
              <div className="mt-5 flex items-center justify-center gap-4 text-sm sm:text-base font-extrabold text-[#FFFDF5] drop-shadow-[0_2px_0_#2B241D]">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Trophy className="w-4 h-4 text-[#FFD43B]" strokeWidth={2.6} />
                  Best {hud.bestScore}
                </span>
                <span aria-hidden="true" className="opacity-75">·</span>
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Coins className="w-4 h-4 text-[#FFD43B]" strokeWidth={2.6} />
                  {hud.totalCoins} coins
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={startGame}
              className="game-btn-primary mt-8 w-full max-w-[260px] h-14 sm:h-16 rounded-2xl flex items-center justify-center gap-2.5 text-xl sm:text-2xl font-bold tracking-tight cursor-pointer whitespace-nowrap"
            >
              <Play className="w-6 h-6" fill="currentColor" strokeWidth={2.2} />
              Start Game
            </button>
          </div>

          <p className="text-center text-xs sm:text-sm font-bold text-[#FFFDF5] drop-shadow-[0_1.5px_0_#2B241D] pb-2">
            Tap, swipe, or use arrows to hop safely
          </p>
        </div>
      )}

      {/* Ergonomic Mobile Touch D-Pad (bottom thumb zone) */}
      {hud.phase === 'PLAYING' && (
        <div
          className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 flex flex-col items-center md:items-end justify-end pb-safe px-4 md:pr-6"
          aria-label="Touch controls"
        >
          <div className="pointer-events-auto flex flex-col items-center gap-1.5 md:opacity-90">
            {/* Up (Primary Forward Hop) */}
            <button
              type="button"
              aria-label="Move up"
              data-pressed={pressedDir === 'up'}
              onPointerDown={handleDpadDown('up')}
              onPointerUp={handleDpadUp}
              onPointerCancel={handleDpadUp}
              onPointerLeave={handleDpadUp}
              className="dpad-btn dpad-btn-primary w-[66px] h-[56px] sm:w-[68px] sm:h-[58px] rounded-2xl flex items-center justify-center cursor-pointer"
            >
              <ArrowUp className="w-7 h-7" strokeWidth={3.1} />
            </button>

            {/* Left / Down / Right row */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Move left"
                data-pressed={pressedDir === 'left'}
                onPointerDown={handleDpadDown('left')}
                onPointerUp={handleDpadUp}
                onPointerCancel={handleDpadUp}
                onPointerLeave={handleDpadUp}
                className="dpad-btn w-[60px] h-[54px] sm:w-[62px] sm:h-[56px] rounded-2xl flex items-center justify-center cursor-pointer"
              >
                <ArrowLeft className="w-7 h-7" strokeWidth={3.1} />
              </button>

              <button
                type="button"
                aria-label="Move down"
                data-pressed={pressedDir === 'down'}
                onPointerDown={handleDpadDown('down')}
                onPointerUp={handleDpadUp}
                onPointerCancel={handleDpadUp}
                onPointerLeave={handleDpadUp}
                className="dpad-btn w-[60px] h-[54px] sm:w-[62px] sm:h-[56px] rounded-2xl flex items-center justify-center cursor-pointer"
              >
                <ArrowDown className="w-7 h-7" strokeWidth={3.1} />
              </button>

              <button
                type="button"
                aria-label="Move right"
                data-pressed={pressedDir === 'right'}
                onPointerDown={handleDpadDown('right')}
                onPointerUp={handleDpadUp}
                onPointerCancel={handleDpadUp}
                onPointerLeave={handleDpadUp}
                className="dpad-btn w-[60px] h-[54px] sm:w-[62px] sm:h-[56px] rounded-2xl flex items-center justify-center cursor-pointer"
              >
                <ArrowRight className="w-7 h-7" strokeWidth={3.1} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {hud.phase === 'PAUSED' && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center px-6 bg-[#2B241D]/45 backdrop-blur-[2px]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="game-card animate-card-pop w-full max-w-[310px] rounded-3xl p-6 text-center">
            <h2 className="font-display text-3xl font-bold text-[#2B241D] tracking-tight">
              Paused
            </h2>
            <p className="mt-1 text-sm font-bold text-[#6E6050] tabular-nums">
              Score {hud.score} · Coins {hud.coins}
            </p>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={togglePause}
                className="game-btn-primary w-full h-13 rounded-2xl flex items-center justify-center gap-2 text-lg font-bold cursor-pointer whitespace-nowrap"
              >
                <Play className="w-5 h-5" fill="currentColor" strokeWidth={2.4} />
                Resume
              </button>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={startGame}
                  className="game-btn-secondary h-12 rounded-2xl flex items-center justify-center gap-1.5 text-base font-bold cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" strokeWidth={2.8} />
                  Restart
                </button>
                <button
                  type="button"
                  onClick={goHome}
                  className="game-btn-secondary h-12 rounded-2xl flex items-center justify-center gap-1.5 text-base font-bold cursor-pointer whitespace-nowrap"
                >
                  <Home className="w-4 h-4" strokeWidth={2.8} />
                  Home
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Game Over Modal */}
      {hud.phase === 'GAME_OVER' && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center px-6 bg-[#2B241D]/48 backdrop-blur-[2px]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="game-card animate-card-pop w-full max-w-[330px] rounded-3xl p-6 text-center">
            <h2 className="font-display text-[2rem] leading-tight font-bold text-[#E0483A] tracking-tight">
              Game Over
            </h2>

            {hud.newRecord && (
              <div className="animate-record-pulse mt-1 inline-flex items-center gap-1.5 text-sm font-extrabold text-[#B45309]">
                <Trophy className="w-4 h-4 text-[#F59E0B]" strokeWidth={2.8} />
                New High Score
              </div>
            )}

            {/* Clean 3-column unboxed stat summary */}
            <div className="mt-5 grid grid-cols-3 divide-x divide-[#2B241D]/15 py-3 bg-[#FFFDF8]/70 rounded-2xl border-2 border-[#2B241D]/12">
              <div className="px-2">
                <div className="text-[11px] font-extrabold text-[#6E6050]">Score</div>
                <div className="font-display text-2xl font-bold text-[#2B241D] tabular-nums mt-0.5">
                  {hud.score}
                </div>
              </div>
              <div className="px-2">
                <div className="text-[11px] font-extrabold text-[#6E6050]">Best</div>
                <div className="font-display text-2xl font-bold text-[#B45309] tabular-nums mt-0.5">
                  {hud.bestScore}
                </div>
              </div>
              <div className="px-2">
                <div className="text-[11px] font-extrabold text-[#6E6050]">Coins</div>
                <div className="font-display text-2xl font-bold text-[#2B241D] tabular-nums mt-0.5 inline-flex items-center justify-center gap-1">
                  <Coins className="w-4 h-4 text-[#F59E0B]" strokeWidth={2.8} />
                  {hud.coins}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={startGame}
                className="game-btn-primary w-full h-14 rounded-2xl flex items-center justify-center gap-2 text-xl font-bold cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-5 h-5" strokeWidth={2.8} />
                Restart
              </button>
              <button
                type="button"
                onClick={goHome}
                className="game-btn-secondary w-full h-11 rounded-2xl flex items-center justify-center gap-1.5 text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                <Home className="w-4 h-4" strokeWidth={2.6} />
                Back to Title
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
