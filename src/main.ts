import './style.css';
import { SCENARIOS } from './data/scenarios';
import { TERRAIN_DATA } from './data/terrain';
import { DOCTRINE_COSTS, UNIT_TEMPLATES } from './data/units';
import { runAITurn } from './engine/ai';
import { getVeterancyLevel } from './engine/combat';
import { GameEngine } from './engine/gameEngine';
import { getNeighbors, getTile, getUnitAt, HEX_SIZE, hexToPixel } from './engine/hexMath';
import { sound } from './engine/sound';
import { isHexVisibleToPlayer, updateFogOfWar } from './engine/supplyAndFog';
import { CanvasRenderer } from './renderer/canvasRenderer';
import type { DoctrineType, UnitType } from './types/game';

const engine = new GameEngine('normandy_1944');

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const minimap = document.getElementById('minimap-canvas') as HTMLCanvasElement;
const renderer = new CanvasRenderer(canvas, engine);
renderer.setMinimap(minimap);

engine.onVisualEvent = (ev) => renderer.addVisualEvent(ev);

// DOM elements
const scenarioSelect = document.getElementById('scenario-select') as HTMLSelectElement;
const turnPill = document.getElementById('turn-pill')!;
const weatherPill = document.getElementById('weather-pill')!;
const vpPill = document.getElementById('vp-pill')!;
const resourceBar = document.getElementById('resource-bar')!;
const inspectorContent = document.getElementById('inspector-content')!;
const doctrineList = document.getElementById('doctrine-list')!;
const combatLog = document.getElementById('combat-log')!;
const combatTooltip = document.getElementById('combat-tooltip')!;
const doctrineBanner = document.getElementById('doctrine-banner')!;
const doctrineBannerText = document.getElementById('doctrine-banner-text')!;
const victoryModal = document.getElementById('victory-modal')!;
const modalTitle = document.getElementById('modal-title')!;
const modalReason = document.getElementById('modal-reason')!;

const btnSupply = document.getElementById('btn-supply')!;
const btnFow = document.getElementById('btn-fow')!;
const btnMute = document.getElementById('btn-mute')!;
const btnSave = document.getElementById('btn-save')!;
const btnLoad = document.getElementById('btn-load')!;
const btnEndTurn = document.getElementById('btn-end-turn') as HTMLButtonElement;
const btnCancelDoctrine = document.getElementById('btn-cancel-doctrine')!;
const btnZoomIn = document.getElementById('btn-zoom-in')!;
const btnZoomOut = document.getElementById('btn-zoom-out')!;
const btnCenter = document.getElementById('btn-center')!;
const btnRestart = document.getElementById('btn-restart')!;

// Populate scenarios
for (const s of SCENARIOS) {
  const opt = document.createElement('option');
  opt.value = s.config.id;
  opt.textContent = `${s.config.title} (${s.config.date})`;
  scenarioSelect.appendChild(opt);
}

function resizeCanvas() {
  const parent = canvas.parentElement!;
  canvas.width = parent.clientWidth;
  canvas.height = parent.clientHeight;
}
window.addEventListener('resize', () => {
  resizeCanvas();
});
resizeCanvas();
renderer.centerOnMap();

// Animation loop
function loop() {
  renderer.render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

let isAiRunning = false;

function refreshUI() {
  const state = engine.state;
  const pFaction = state.playerFaction;
  const res = state.resources[pFaction];

  turnPill.textContent = `TURN ${state.turn} / ${state.maxTurns}`;
  const weatherIcons: Record<string, string> = {
    clear: '☀ CLEAR',
    rain: '🌧 RAIN',
    fog: '🌫 FOG',
    frost: '❄ FROST',
  };
  weatherPill.textContent = weatherIcons[state.weather] || state.weather.toUpperCase();

  const alliesVP = engine.getVictoryPoints('allies');
  const axisVP = engine.getVictoryPoints('axis');
  vpPill.textContent = `VP: Allies ${alliesVP}/${state.vpTarget} | Axis ${axisVP}`;

  resourceBar.innerHTML = `
    <div class="res-item"><span>MP:</span><strong>${res.manpower}</strong><span class="res-inc">+${res.manpowerIncome}</span></div>
    <div class="res-item"><span>FUEL:</span><strong>${res.fuel}</strong><span class="res-inc">+${res.fuelIncome}</span></div>
    <div class="res-item"><span>MUN:</span><strong>${res.munitions}</strong><span class="res-inc">+${res.munitionsIncome}</span></div>
    <div class="res-item"><span>CP:</span><strong>${res.commandPoints}</strong><span class="res-inc">+2</span></div>
  `;

  btnSupply.classList.toggle('active', state.showSupplyOverlay);
  btnFow.classList.toggle('active', state.enableFogOfWar);
  btnEndTurn.disabled = isAiRunning || state.activeFaction !== pFaction || !!state.winner;
  btnEndTurn.textContent = isAiRunning ? 'AXIS TURN...' : 'END TURN';

  // Doctrine banner
  if (state.activeDoctrine) {
    doctrineBanner.classList.remove('hidden');
    doctrineBannerText.textContent = `TARGETING: ${DOCTRINE_COSTS[state.activeDoctrine].name} — Click a hex`;
  } else {
    doctrineBanner.classList.add('hidden');
  }

  // Doctrines list
  doctrineList.innerHTML = '';
  (Object.keys(DOCTRINE_COSTS) as DoctrineType[]).forEach((key) => {
    const doc = DOCTRINE_COSTS[key];
    const btn = document.createElement('button');
    btn.className = 'doctrine-btn';
    const canAfford = res.commandPoints >= doc.cp && res.munitions >= doc.munitions && !isAiRunning && !state.winner;
    btn.disabled = !canAfford;
    btn.innerHTML = `
      <div class="doctrine-top">
        <span>${doc.name}</span>
        <span class="doctrine-cost">${doc.cp} CP · ${doc.munitions} MUN</span>
      </div>
      <div class="doctrine-desc">${doc.description}</div>
    `;
    btn.onclick = () => {
      sound.playClick();
      state.activeDoctrine = key;
      refreshUI();
    };
    doctrineList.appendChild(btn);
  });

  // Inspector
  renderInspector();

  // Combat Log
  combatLog.innerHTML = state.logs
    .slice(0, 30)
    .map(
      (l) =>
        `<div class="log-entry log-${l.type}"><strong>[T${l.turn}]</strong> ${l.message}</div>`
    )
    .join('');

  // Victory modal
  if (state.winner) {
    victoryModal.classList.remove('hidden');
    modalTitle.textContent =
      state.winner === pFaction
        ? 'VICTORY ACHIEVED'
        : state.winner === 'draw'
        ? 'OPERATION STALEMATE'
        : 'DEFEAT';
    modalReason.textContent = state.winReason || '';
  } else {
    victoryModal.classList.add('hidden');
  }
}

function renderInspector() {
  const state = engine.state;
  const unit = engine.getSelectedUnit();
  const hex = state.selectedHex;

  if (!hex) {
    inspectorContent.innerHTML =
      '<div class="muted-text">Select a unit or sector on the map to inspect terrain, supply, and combat capabilities.</div>';
    return;
  }

  const tile = getTile(state, hex.q, hex.r);
  if (!tile) return;

  const visible = isHexVisibleToPlayer(state, hex);
  const terrainInfo = TERRAIN_DATA[tile.terrain];
  const sup = state.playerFaction === 'allies' ? tile.supplyAllies : tile.supplyAxis;

  let html = `
    <div style="margin-bottom:8px; padding-bottom:6px; border-bottom:1px solid var(--border-olive);">
      <strong>${tile.name || terrainInfo.label}</strong> <span class="muted-text">(${tile.q},${tile.r})</span><br/>
      <span class="muted-text">Terrain:</span> ${terrainInfo.label} (Def ${terrainInfo.defenseBonus >= 0 ? '+' : ''}${terrainInfo.defenseBonus}%)<br/>
      <span class="muted-text">Supply:</span> <strong style="color:${sup === 'supplied' ? '#66bb6a' : sup === 'low' ? '#ffb74d' : '#ef5350'}">${sup.toUpperCase()}</strong>
      ${tile.isVictoryPoint ? ' · <span style="color:#ffd54f">★ Victory Point</span>' : ''}
    </div>
  `;

  if (unit && (unit.faction === state.playerFaction || visible)) {
    const tpl = UNIT_TEMPLATES[unit.type];
    const vet = getVeterancyLevel(unit.xp);
    html += `
      <div class="unit-title-row">
        <span class="unit-name">${unit.name}</span>
        <span class="faction-badge badge-${unit.faction}">${unit.faction}</span>
      </div>
      <div class="muted-text" style="font-size:0.74rem; margin-bottom:4px;">${tpl.description}</div>
      <div class="stat-grid">
        <div>HP: <strong>${unit.hp}/${unit.maxHp}</strong></div>
        <div>Morale: <strong>${unit.morale}/${unit.maxMorale}</strong></div>
        <div>Move: <strong>${unit.moveLeft}/${unit.maxMove}</strong></div>
        <div>Ammo: <strong>${unit.ammo}/${unit.maxAmmo}</strong></div>
        <div>Fuel: <strong>${tpl.maxFuel > 0 ? `${unit.fuel}/${unit.maxFuel}` : 'N/A'}</strong></div>
        <div>Vet: <strong>${'★'.repeat(vet) || 'Recruit'}</strong></div>
        <div>Soft Atk: <strong>${tpl.softAttack}</strong></div>
        <div>Hard Atk: <strong>${tpl.hardAttack}</strong></div>
        <div>Armor: <strong>${tpl.armor}</strong></div>
        <div>Pen: <strong>${tpl.penetration}</strong></div>
      </div>
    `;

    if (unit.faction === state.playerFaction && !isAiRunning && !state.winner) {
      const canEntrench = unit.moveLeft >= 1 && unit.entrenched < 2;
      const canResupply = unit.moveLeft >= 1 && unit.supplyStatus !== 'cut_off';
      const canReinforce =
        unit.moveLeft >= 1 &&
        unit.hp < unit.maxHp &&
        unit.supplyStatus !== 'cut_off' &&
        state.resources[unit.faction].manpower >= 25 &&
        state.resources[unit.faction].munitions >= 15;

      // Check adjacent river for engineer bridge building
      const adjRiver = tpl.canBuildBridge
        ? getNeighbors(unit.q, unit.r, state.width, state.height).find(
            (n) => getTile(state, n.q, n.r)?.terrain === 'river'
          )
        : undefined;

      html += `<div class="action-grid">
        <button id="act-entrench" class="tactical-btn small-btn" ${canEntrench ? '' : 'disabled'}>Dig In (${unit.entrenched}/2)</button>
        <button id="act-resupply" class="tactical-btn small-btn" ${canResupply ? '' : 'disabled'}>Resupply</button>
        <button id="act-reinforce" class="tactical-btn small-btn" ${canReinforce ? '' : 'disabled'}>Reinforce (25MP/15M)</button>
        ${
          adjRiver
            ? `<button id="act-bridge" class="tactical-btn small-btn" ${unit.moveLeft >= 1 && state.resources[unit.faction].munitions >= 20 ? '' : 'disabled'}>Build Bridge (20M)</button>`
            : ''
        }
      </div>`;
    }
  } else if (
    !unit &&
    tile.owner === state.playerFaction &&
    (tile.isFactory || tile.isSupplyHub) &&
    !isAiRunning &&
    !state.winner
  ) {
    // Show recruitment options!
    const res = state.resources[state.playerFaction];
    const recruitable: UnitType[] = [
      'infantry',
      'engineer',
      'paratrooper',
      'recon',
      'medium_tank',
      'heavy_tank',
      'artillery',
      'anti_tank',
      'anti_air',
      'supply_truck',
    ];
    html += `<div style="font-weight:600; color:var(--accent-brass); margin-top:6px;">DEPLOY REINFORCEMENTS</div>`;
    html += `<div class="recruit-list">`;
    for (const uType of recruitable) {
      const tpl = UNIT_TEMPLATES[uType];
      const afford =
        res.manpower >= tpl.costManpower &&
        res.munitions >= tpl.costMunitions &&
        res.fuel >= tpl.costFuel;
      html += `
        <div class="recruit-item">
          <div>
            <div style="font-weight:600; font-size:0.78rem;">${tpl.nameAllies}</div>
            <div class="recruit-meta">${tpl.costManpower}MP · ${tpl.costMunitions}M · ${tpl.costFuel}F</div>
          </div>
          <button class="tactical-btn small-btn btn-recruit" data-type="${uType}" ${afford ? '' : 'disabled'}>Deploy</button>
        </div>
      `;
    }
    html += `</div>`;
  }

  inspectorContent.innerHTML = html;

  // Bind dynamic buttons
  document.getElementById('act-entrench')?.addEventListener('click', () => {
    if (unit && engine.entrenchUnit(unit)) refreshUI();
  });
  document.getElementById('act-resupply')?.addEventListener('click', () => {
    if (unit && engine.resupplyUnit(unit)) refreshUI();
  });
  document.getElementById('act-reinforce')?.addEventListener('click', () => {
    if (unit && engine.reinforceUnit(unit)) refreshUI();
  });
  document.getElementById('act-bridge')?.addEventListener('click', () => {
    if (!unit) return;
    const adjRiver = getNeighbors(unit.q, unit.r, state.width, state.height).find(
      (n) => getTile(state, n.q, n.r)?.terrain === 'river'
    );
    if (adjRiver && engine.buildBridge(unit, adjRiver.q, adjRiver.r)) refreshUI();
  });
  document.querySelectorAll('.btn-recruit').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uType = (btn as HTMLElement).dataset.type as UnitType;
      const deployed = engine.recruitUnit(uType, tile.q, tile.r);
      if (deployed) {
        state.selectedUnitId = deployed.id;
        refreshUI();
      }
    });
  });
}

// Canvas Mouse & Pan/Zoom Interaction
let isDragging = false;
let dragMoved = false;
let dragStartX = 0;
let dragStartY = 0;
let camStartX = 0;
let camStartY = 0;

canvas.addEventListener('mousedown', (e) => {
  isDragging = true;
  dragMoved = false;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  camStartX = renderer.camX;
  camStartY = renderer.camY;
});

window.addEventListener('mousemove', (e) => {
  if (isDragging) {
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      dragMoved = true;
      renderer.camX = camStartX + dx;
      renderer.camY = camStartY + dy;
    }
  }
});

canvas.addEventListener('mousemove', (e) => {
  if (isDragging && dragMoved) {
    combatTooltip.classList.add('hidden');
    return;
  }
  const h = renderer.screenToHex(e.clientX, e.clientY);
  renderer.hoverHex = h;

  // Show combat preview tooltip if hovering attackable enemy
  const preview = engine.getCombatPreview(h.q, h.r);
  if (preview) {
    combatTooltip.classList.remove('hidden');
    combatTooltip.style.left = `${e.offsetX + 16}px`;
    combatTooltip.style.top = `${e.offsetY + 16}px`;
    combatTooltip.innerHTML = `
      <div style="font-weight:700; color:#ffd54f; margin-bottom:4px;">COMBAT FORECAST</div>
      <div>Target Loss: <strong style="color:#ff5252">~${preview.expectedDefenderLoss} HP</strong> (Morale -${preview.expectedDefenderMoraleLoss})</div>
      <div>Counter Loss: <strong style="color:#ffb74d">${preview.modifiers.isCounterFireBlocked ? '0 (No Counter)' : `~${preview.expectedAttackerLoss} HP`}</strong></div>
      ${preview.canRetreat ? '<div style="color:#81d4fa">⚡ Likely to Retreat!</div>' : ''}
      ${preview.summaryNotes.map((n) => `<div style="color:#b0bec5; font-size:0.7rem;">• ${n}</div>`).join('')}
    `;
  } else {
    combatTooltip.classList.add('hidden');
  }
});

function handleCanvasTap(clientX: number, clientY: number) {
  if (isAiRunning || engine.state.winner) return;

  const h = renderer.screenToHex(clientX, clientY);
  const tile = getTile(engine.state, h.q, h.r);
  if (!tile) return;

  // 1. Doctrine targeting mode
  if (engine.state.activeDoctrine) {
    engine.executeDoctrine(engine.state.activeDoctrine, h);
    engine.state.activeDoctrine = null;
    refreshUI();
    return;
  }

  const selected = engine.getSelectedUnit();
  const clickedUnit = getUnitAt(engine.state, h.q, h.r);

  // 2. If we have a selected friendly unit, try attack or move
  if (selected && selected.faction === engine.state.playerFaction) {
    if (clickedUnit && clickedUnit.faction !== engine.state.playerFaction) {
      const res = engine.attackUnit(selected, clickedUnit);
      if (res) {
        combatTooltip.classList.add('hidden');
        refreshUI();
        return;
      }
    }

    if (!clickedUnit) {
      const moved = engine.moveUnit(selected, h.q, h.r);
      if (moved) {
        engine.state.selectedHex = h;
        refreshUI();
        return;
      }
    }
  }

  // 3. Otherwise select unit or hex
  sound.playClick();
  engine.state.selectedHex = h;
  if (clickedUnit && (clickedUnit.faction === engine.state.playerFaction || isHexVisibleToPlayer(engine.state, h))) {
    engine.state.selectedUnitId = clickedUnit.id;
  } else {
    engine.state.selectedUnitId = null;
  }
  refreshUI();
}

window.addEventListener('mouseup', (e) => {
  if (!isDragging) return;
  isDragging = false;
  if (dragMoved) return;
  if (e.target !== canvas) return;
  handleCanvasTap(e.clientX, e.clientY);
});

// Touch support for Android (1-finger pan/tap, 2-finger pinch-to-zoom)
let touchStartDist = 0;
let touchStartZoom = 1;
let lastTouchX = 0;
let lastTouchY = 0;

canvas.addEventListener(
  'touchstart',
  (e) => {
    if (e.touches.length === 1) {
      isDragging = true;
      dragMoved = false;
      dragStartX = e.touches[0].clientX;
      dragStartY = e.touches[0].clientY;
      lastTouchX = dragStartX;
      lastTouchY = dragStartY;
      camStartX = renderer.camX;
      camStartY = renderer.camY;
    } else if (e.touches.length === 2) {
      isDragging = false;
      dragMoved = true;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      touchStartDist = Math.hypot(dx, dy);
      touchStartZoom = renderer.zoom;
    }
  },
  { passive: true }
);

canvas.addEventListener(
  'touchmove',
  (e) => {
    e.preventDefault();
    if (e.touches.length === 1 && isDragging) {
      const dx = e.touches[0].clientX - dragStartX;
      const dy = e.touches[0].clientY - dragStartY;
      lastTouchX = e.touches[0].clientX;
      lastTouchY = e.touches[0].clientY;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
        dragMoved = true;
        renderer.camX = camStartX + dx;
        renderer.camY = camStartY + dy;
      }
    } else if (e.touches.length === 2 && touchStartDist > 0) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scale = dist / touchStartDist;
      renderer.zoom = Math.max(0.55, Math.min(1.8, touchStartZoom * scale));
    }
  },
  { passive: false }
);

canvas.addEventListener('touchend', (e) => {
  if (e.touches.length === 0) {
    if (isDragging && !dragMoved) {
      handleCanvasTap(lastTouchX, lastTouchY);
    }
    isDragging = false;
    touchStartDist = 0;
  }
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.1 : 0.9;
  renderer.zoom = Math.max(0.55, Math.min(1.8, renderer.zoom * factor));
});

// Minimap click-to-pan
minimap.addEventListener('click', (e) => {
  const rect = minimap.getBoundingClientRect();
  const mx = (e.clientX - rect.left) / minimap.width;
  const my = (e.clientY - rect.top) / minimap.height;
  const q = Math.floor(mx * engine.state.width);
  const r = Math.floor(my * engine.state.height);
  const p = hexToPixel(q, r, HEX_SIZE);
  renderer.camX = canvas.width / 2 - p.x * renderer.zoom;
  renderer.camY = canvas.height / 2 - p.y * renderer.zoom;
});

// Top bar buttons & shortcuts
btnSupply.addEventListener('click', () => {
  engine.state.showSupplyOverlay = !engine.state.showSupplyOverlay;
  sound.playClick();
  refreshUI();
});

btnFow.addEventListener('click', () => {
  engine.state.enableFogOfWar = !engine.state.enableFogOfWar;
  updateFogOfWar(engine.state);
  sound.playClick();
  refreshUI();
});

btnMute.addEventListener('click', () => {
  sound.muted = !sound.muted;
  btnMute.textContent = sound.muted ? 'Muted' : 'Audio';
});

btnSave.addEventListener('click', () => {
  engine.saveToLocalStorage();
  engine.addLog('system', 'system', 'Campaign state saved to browser storage.');
  sound.playClick();
  refreshUI();
});

btnLoad.addEventListener('click', () => {
  if (engine.loadFromLocalStorage()) {
    scenarioSelect.value = engine.state.scenarioId;
    sound.playCapture();
    refreshUI();
  }
});

btnCancelDoctrine.addEventListener('click', () => {
  engine.state.activeDoctrine = null;
  refreshUI();
});

btnZoomIn.addEventListener('click', () => {
  renderer.zoom = Math.min(1.8, renderer.zoom + 0.15);
});
btnZoomOut.addEventListener('click', () => {
  renderer.zoom = Math.max(0.55, renderer.zoom - 0.15);
});
btnCenter.addEventListener('click', () => {
  renderer.zoom = 1.0;
  renderer.centerOnMap();
});

scenarioSelect.addEventListener('change', () => {
  if (isAiRunning) return;
  engine.loadScenario(scenarioSelect.value);
  renderer.centerOnMap();
  refreshUI();
});

btnRestart.addEventListener('click', () => {
  engine.loadScenario(engine.state.scenarioId);
  renderer.centerOnMap();
  refreshUI();
});

async function handleEndTurn() {
  if (isAiRunning || engine.state.winner) return;
  isAiRunning = true;
  sound.playClick();

  const enemyFaction = engine.state.playerFaction === 'allies' ? 'axis' : 'allies';
  engine.startFactionTurn(enemyFaction);
  refreshUI();

  if (!engine.state.winner) {
    await runAITurn(engine, () => refreshUI());
  }

  if (!engine.state.winner) {
    engine.startFactionTurn(engine.state.playerFaction);
  }
  isAiRunning = false;
  refreshUI();
}

btnEndTurn.addEventListener('click', handleEndTurn);

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.key === 's' || e.key === 'S') {
    engine.state.showSupplyOverlay = !engine.state.showSupplyOverlay;
    refreshUI();
  } else if (e.key === 'f' || e.key === 'F') {
    engine.state.enableFogOfWar = !engine.state.enableFogOfWar;
    updateFogOfWar(engine.state);
    refreshUI();
  } else if (e.key === 'Escape') {
    engine.state.activeDoctrine = null;
    engine.state.selectedUnitId = null;
    refreshUI();
  } else if (e.key === 'ArrowLeft' || e.key === 'a') {
    renderer.camX += 35;
  } else if (e.key === 'ArrowRight' || e.key === 'd') {
    renderer.camX -= 35;
  } else if (e.key === 'ArrowUp' || e.key === 'w') {
    renderer.camY += 35;
  } else if (e.key === 'ArrowDown') {
    renderer.camY -= 35;
  }
});

refreshUI();
