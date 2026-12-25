import './style.css';
import { CONQUEST_SCENARIOS } from './data/scenarios';
import { TERRAIN_DATA } from './data/terrain';
import { AIR_STRIKE_COSTS, TECH_UPGRADE_INFO, UNIT_TEMPLATES } from './data/units';
import { runAITurnForNation } from './engine/ai';
import { GameEngine } from './engine/gameEngine';
import { getTile, getUnitAt, HEX_SIZE, hexToPixel } from './engine/hexMath';
import { sound } from './engine/sound';
import { isHexVisibleToPlayer, updateFogOfWar } from './engine/supplyAndFog';
import { CanvasRenderer } from './renderer/canvasRenderer';
import type { AirStrikeType, NationId, TechCategory, UnitType } from './types/game';

const engine = new GameEngine('conquest_1939', 'germany');

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const minimap = document.getElementById('minimap-canvas') as HTMLCanvasElement;
const renderer = new CanvasRenderer(canvas, engine);
renderer.setMinimap(minimap);
engine.onVisualEvent = (ev) => renderer.addVisualEvent(ev);

// DOM
const scenarioSelect = document.getElementById('scenario-select') as HTMLSelectElement;
const nationSelect = document.getElementById('nation-select') as HTMLSelectElement;
const turnPill = document.getElementById('turn-pill')!;
const weatherPill = document.getElementById('weather-pill')!;
const resourceBar = document.getElementById('resource-bar')!;
const inspectorContent = document.getElementById('inspector-content')!;
const combatLog = document.getElementById('combat-log')!;
const combatTooltip = document.getElementById('combat-tooltip')!;
const airBanner = document.getElementById('air-banner')!;
const airBannerText = document.getElementById('air-banner-text')!;
const hqModal = document.getElementById('hq-modal')!;
const hqModalTitle = document.getElementById('hq-modal-title')!;
const hqModalBody = document.getElementById('hq-modal-body')!;
const victoryModal = document.getElementById('victory-modal')!;
const modalTitle = document.getElementById('modal-title')!;
const modalReason = document.getElementById('modal-reason')!;

const btnTech = document.getElementById('btn-tech')!;
const btnGenerals = document.getElementById('btn-generals')!;
const btnDiplomacy = document.getElementById('btn-diplomacy')!;
const btnFow = document.getElementById('btn-fow')!;
const btnMute = document.getElementById('btn-mute')!;
const btnSave = document.getElementById('btn-save')!;
const btnLoad = document.getElementById('btn-load')!;
const btnEndTurn = document.getElementById('btn-end-turn') as HTMLButtonElement;
const btnCancelAir = document.getElementById('btn-cancel-air')!;
const btnCloseHq = document.getElementById('btn-close-hq')!;
const btnZoomIn = document.getElementById('btn-zoom-in')!;
const btnZoomOut = document.getElementById('btn-zoom-out')!;
const btnCenter = document.getElementById('btn-center')!;
const btnRestart = document.getElementById('btn-restart')!;

let recruitStackSize = 1;
let isAiRunning = false;

function populateSelectors() {
  scenarioSelect.innerHTML = '';
  for (const s of CONQUEST_SCENARIOS) {
    const opt = document.createElement('option');
    opt.value = s.config.id;
    opt.textContent = s.config.title;
    scenarioSelect.appendChild(opt);
  }
  scenarioSelect.value = engine.state.scenarioId;
  populateNationSelector();
}

function populateNationSelector() {
  const def = CONQUEST_SCENARIOS.find((s) => s.config.id === engine.state.scenarioId) || CONQUEST_SCENARIOS[0];
  nationSelect.innerHTML = '';
  for (const nid of def.config.playableNations) {
    const opt = document.createElement('option');
    opt.value = nid;
    const n = engine.state.nations[nid];
    opt.textContent = `${n.flagEmoji} ${n.name} (${n.faction.toUpperCase()})`;
    nationSelect.appendChild(opt);
  }
  nationSelect.value = engine.state.playerNation;
}

populateSelectors();

function resizeCanvas() {
  const parent = canvas.parentElement!;
  canvas.width = parent.clientWidth;
  canvas.height = parent.clientHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();
renderer.centerOnMap();

function loop() {
  renderer.render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

function refreshUI() {
  const state = engine.state;
  const pNation = state.nations[state.playerNation];

  turnPill.textContent = `TURN ${state.turn}/${state.maxTurns}`;
  weatherPill.textContent = state.weather === 'rain' ? '🌧 RAIN' : state.weather === 'fog' ? '🌫 FOG' : '☀ CLEAR';

  resourceBar.innerHTML = `
    <div class="res-item"><span>$</span><strong>${pNation.money}</strong><span class="res-inc">+${pNation.moneyIncome}</span></div>
    <div class="res-item"><span>⚙</span><strong>${pNation.industry}</strong><span class="res-inc">+${pNation.industryIncome}</span></div>
    <div class="res-item"><span>⚛</span><strong>${pNation.tech}</strong><span class="res-inc">+${pNation.techIncome}</span></div>
  `;

  btnFow.classList.toggle('active', state.enableFogOfWar);
  btnEndTurn.disabled = isAiRunning || state.activeNation !== state.playerNation || !!state.winner;
  btnEndTurn.textContent = isAiRunning ? `${state.nations[state.activeNation].shortName}...` : 'END TURN';

  if (state.activeAirMission) {
    airBanner.classList.remove('hidden');
    airBannerText.textContent = `${AIR_STRIKE_COSTS[state.activeAirMission.type].name}: Tap target hex in blue circle`;
  } else {
    airBanner.classList.add('hidden');
  }

  renderInspector();

  combatLog.innerHTML = state.logs
    .slice(0, 30)
    .map((l) => `<div class="log-entry log-${l.type}"><strong>[T${l.turn}]</strong> ${l.message}</div>`)
    .join('');

  if (state.winner) {
    victoryModal.classList.remove('hidden');
    const pFaction = pNation.faction;
    modalTitle.textContent = state.winner === pFaction ? 'CONQUEST VICTORY!' : 'DEFEAT';
    modalReason.textContent = state.winReason || '';
  } else {
    victoryModal.classList.add('hidden');
  }
}

function renderInspector() {
  const state = engine.state;
  const hex = state.selectedHex;
  const unit = engine.getSelectedUnit();

  if (!hex) {
    inspectorContent.innerHTML =
      '<div class="muted-text">Tap a unit or city on the map to command forces, build facilities, or launch air strikes.</div>';
    return;
  }

  const tile = getTile(state, hex.q, hex.r);
  if (!tile) return;

  const terr = TERRAIN_DATA[tile.terrain];
  const owner = tile.nation ? state.nations[tile.nation] : null;
  let html = `
    <div style="margin-bottom:6px; padding-bottom:6px; border-bottom:1px solid var(--border-olive);">
      <strong>${tile.city ? `${tile.city.name} (Lv.${tile.city.level})` : terr.label}</strong>
      ${owner ? `<span class="faction-badge badge-${owner.faction === 'axis' ? 'axis' : 'allies'}" style="margin-left:4px;">${owner.flagEmoji} ${owner.shortName}</span>` : ''}<br/>
      <span class="muted-text">${terr.label} · Def ${terr.defenseBonus >= 0 ? '+' : ''}${terr.defenseBonus}%</span>
      ${tile.city ? `<br/><span style="color:#ffd54f">City HP: ${tile.city.hp}/${tile.city.maxHp}</span>` : ''}
    </div>
  `;

  if (unit && isHexVisibleToPlayer(state, hex)) {
    const tpl = UNIT_TEMPLATES[unit.type];
    const gen = unit.generalId ? state.generals[unit.generalId] : null;
    html += `
      <div class="unit-title-row">
        <span class="unit-name">${unit.name} (${unit.stackSize}x)</span>
      </div>
      ${gen ? `<div style="color:#ffd54f; font-size:0.75rem; margin-bottom:4px;">★ Gen. ${gen.name} — ${gen.skillDesc}</div>` : ''}
      <div class="stat-grid">
        <div>HP: <strong>${unit.hp}/${unit.maxHp}</strong></div>
        <div>Move: <strong>${unit.moveLeft}/${unit.maxMove}</strong></div>
        <div>Soft Atk: <strong>${tpl.softAttack}</strong></div>
        <div>Hard Atk: <strong>${tpl.hardAttack}</strong></div>
        <div>Armor: <strong>${tpl.armor}</strong></div>
        <div>Range: <strong>${tpl.attackRange}</strong></div>
      </div>
    `;
    if (unit.nation === state.playerNation && !unit.generalId && !isAiRunning) {
      html += `<button id="btn-assign-gen" class="tactical-btn small-btn" style="width:100%; margin-bottom:8px;">★ Assign General to Unit</button>`;
    }
  }

  // Friendly City Controls
  if (tile.city && tile.nation === state.playerNation && !isAiRunning && !state.winner) {
    const c = tile.city;
    const pNation = state.nations[state.playerNation];

    html += `<div class="section-sub">CITY FACILITIES</div>`;
    html += `<div class="action-grid">`;
    html += `<button class="tactical-btn small-btn btn-fac" data-fac="factory" ${c.hasFactory || pNation.money < 120 ? 'disabled' : ''}>${c.hasFactory ? '✓ Factory' : '+Factory ($120)'}</button>`;
    html += `<button class="tactical-btn small-btn btn-fac" data-fac="airport" ${c.hasAirport || pNation.money < 140 || pNation.industry < 40 ? 'disabled' : ''}>${c.hasAirport ? '✓ Airport' : '+Airport ($140/40⚙)'}</button>`;
    html += `<button class="tactical-btn small-btn btn-fac" data-fac="techlab" ${c.hasTechLab || pNation.money < 130 || pNation.industry < 30 ? 'disabled' : ''}>${c.hasTechLab ? '✓ Tech Lab' : '+TechLab ($130/30⚙)'}</button>`;
    html += `<button class="tactical-btn small-btn btn-fac" data-fac="market" ${c.hasMarket || pNation.money < 100 ? 'disabled' : ''}>${c.hasMarket ? '✓ Market' : '+Market ($100)'}</button>`;
    if (c.hp < c.maxHp) {
      html += `<button class="tactical-btn small-btn btn-fac" data-fac="repair" ${pNation.money < 60 ? 'disabled' : ''}>Repair City ($60)</button>`;
    }
    html += `</div>`;

    if (c.hasAirport) {
      html += `<div class="section-sub">AIRPORT COMMAND</div>`;
      html += `<div class="action-grid">`;
      (['fighter', 'bomber', 'strategic_bomber', 'paratroop'] as AirStrikeType[]).forEach((at) => {
        const ai = AIR_STRIKE_COSTS[at];
        const ok = pNation.money >= ai.money && pNation.industry >= ai.industry && pNation.tech >= ai.tech;
        html += `<button class="tactical-btn small-btn btn-air" data-air="${at}" ${ok ? '' : 'disabled'}>✈ ${ai.name.split(' ')[0]} ($${ai.money})</button>`;
      });
      html += `</div>`;
    }

    if (!unit) {
      html += `<div class="section-sub">RECRUIT FORCES</div>`;
      html += `<div class="stack-toggle">
        <button class="tactical-btn small-btn ${recruitStackSize === 1 ? 'active' : ''} btn-stack" data-stack="1">1x</button>
        <button class="tactical-btn small-btn ${recruitStackSize === 2 ? 'active' : ''} btn-stack" data-stack="2">2x</button>
        <button class="tactical-btn small-btn ${recruitStackSize === 3 ? 'active' : ''} btn-stack" data-stack="3">3x</button>
      </div>`;
      const types: UnitType[] =
        tile.terrain === 'port'
          ? ['infantry', 'motorized_inf', 'medium_tank', 'heavy_tank', 'field_artillery', 'rocket_artillery', 'destroyer', 'cruiser', 'battleship', 'carrier']
          : ['infantry', 'motorized_inf', 'commando', 'armored_car', 'medium_tank', 'heavy_tank', 'field_artillery', 'rocket_artillery'];

      html += `<div class="recruit-list">`;
      for (const ut of types) {
        const tpl = UNIT_TEMPLATES[ut];
        const mCost = tpl.costMoney * recruitStackSize;
        const iCost = tpl.costIndustry * recruitStackSize;
        const tCost = tpl.costTech * recruitStackSize;
        const afford = pNation.money >= mCost && pNation.industry >= iCost && pNation.tech >= tCost;
        html += `
          <div class="recruit-item">
            <div>
              <div style="font-weight:600; font-size:0.76rem;">${tpl.name}</div>
              <div class="recruit-meta">$${mCost} · ${iCost}⚙ · ${tCost}⚛</div>
            </div>
            <button class="tactical-btn small-btn btn-recruit" data-type="${ut}" ${afford ? '' : 'disabled'}>Deploy</button>
          </div>
        `;
      }
      html += `</div>`;
    }
  }

  inspectorContent.innerHTML = html;

  document.getElementById('btn-assign-gen')?.addEventListener('click', () => openGeneralsModal(unit?.id || null));
  document.querySelectorAll('.btn-fac').forEach((b) =>
    b.addEventListener('click', () => {
      const fac = (b as HTMLElement).dataset.fac as 'factory' | 'airport' | 'techlab' | 'market' | 'repair';
      if (engine.buildCityFacility(tile.q, tile.r, fac)) refreshUI();
    })
  );
  document.querySelectorAll('.btn-air').forEach((b) =>
    b.addEventListener('click', () => {
      const at = (b as HTMLElement).dataset.air as AirStrikeType;
      const pNation = state.nations[state.playerNation];
      const extraRange = Math.floor((pNation.techLevels.air - 1) / 2);
      state.activeAirMission = {
        sourceCityQ: tile.q,
        sourceCityR: tile.r,
        type: at,
        range: AIR_STRIKE_COSTS[at].range + extraRange,
      };
      refreshUI();
    })
  );
  document.querySelectorAll('.btn-stack').forEach((b) =>
    b.addEventListener('click', () => {
      recruitStackSize = Number((b as HTMLElement).dataset.stack);
      renderInspector();
    })
  );
  document.querySelectorAll('.btn-recruit').forEach((b) =>
    b.addEventListener('click', () => {
      const ut = (b as HTMLElement).dataset.type as UnitType;
      const u = engine.recruitUnit(ut, tile.q, tile.r, recruitStackSize);
      if (u) {
        state.selectedUnitId = u.id;
        refreshUI();
      }
    })
  );
}

// HQ Modals
function openTechModal() {
  const n = engine.state.nations[engine.state.playerNation];
  hqModalTitle.textContent = `⚛ MILITARY ACADEMY (${n.tech} Tech)`;
  hqModalBody.innerHTML = '';
  (Object.keys(TECH_UPGRADE_INFO) as TechCategory[]).forEach((cat) => {
    const info = TECH_UPGRADE_INFO[cat];
    const lvl = n.techLevels[cat];
    const cost = info.baseCost * lvl;
    const row = document.createElement('div');
    row.className = 'hq-row';
    row.innerHTML = `
      <div class="hq-row-info">
        <strong>${info.label} (Lv.${lvl}/5)</strong><br/>
        <span class="muted-text">${info.bonusDesc}</span>
      </div>
      <button class="tactical-btn small-btn" ${lvl >= 5 || n.tech < cost ? 'disabled' : ''}>
        ${lvl >= 5 ? 'MAX' : `Upgrade (${cost}⚛)`}
      </button>
    `;
    row.querySelector('button')!.onclick = () => {
      if (engine.upgradeTech(cat)) {
        openTechModal();
        refreshUI();
      }
    };
    hqModalBody.appendChild(row);
  });
  hqModal.classList.remove('hidden');
}

function openGeneralsModal(assignToUnitId: string | null) {
  const n = engine.state.nations[engine.state.playerNation];
  hqModalTitle.textContent = `★ GENERALS HQ ($${n.money})`;
  hqModalBody.innerHTML = '';
  const gens = Object.values(engine.state.generals);
  for (const g of gens) {
    const row = document.createElement('div');
    row.className = 'hq-row';
    const assigned = !!g.assignedUnitId;
    const canAssign = assignToUnitId && !assigned && n.money >= g.costMoney;
    row.innerHTML = `
      <div class="hq-row-info">
        <strong>${g.rank} ${g.name}</strong> (${engine.state.nations[g.nation].flagEmoji})<br/>
        <span style="color:#ffd54f">Inf:${g.infantryStars}★ Arm:${g.armorStars}★ Art:${g.artilleryStars}★ Mar:${g.marchStars}★</span><br/>
        <span class="muted-text">${g.skillDesc}</span>
      </div>
      <button class="tactical-btn small-btn" ${canAssign ? '' : 'disabled'}>
        ${assigned ? 'In Command' : assignToUnitId ? `Assign ($${g.costMoney})` : `$${g.costMoney}`}
      </button>
    `;
    if (canAssign) {
      row.querySelector('button')!.onclick = () => {
        if (engine.assignGeneral(g.id, assignToUnitId)) {
          hqModal.classList.add('hidden');
          refreshUI();
        }
      };
    }
    hqModalBody.appendChild(row);
  }
  hqModal.classList.remove('hidden');
}

function openDiplomacyModal() {
  const pNation = engine.state.nations[engine.state.playerNation];
  hqModalTitle.textContent = `DIPLOMACY & ALLIANCES`;
  hqModalBody.innerHTML = '';
  (Object.values(engine.state.nations) as typeof pNation[]).forEach((n) => {
    if (n.id === pNation.id) return;
    const row = document.createElement('div');
    row.className = 'hq-row';
    const relation =
      n.defeated ? 'CAPITULATED' : n.faction === 'neutral' ? 'NEUTRAL' : n.faction === pNation.faction ? 'ALLY' : 'AT WAR';
    row.innerHTML = `
      <div class="hq-row-info">
        <strong>${n.flagEmoji} ${n.name}</strong> — <span>${relation}</span><br/>
        <span class="muted-text">Treasury: $${n.money} | Income: +$${n.moneyIncome}/turn</span>
      </div>
      <div>
        ${n.faction === 'neutral' && !n.defeated ? `<button class="tactical-btn small-btn btn-war">Declare War</button>` : ''}
        ${n.faction === pNation.faction && !n.defeated ? `<button class="tactical-btn small-btn btn-aid" ${pNation.money < 100 ? 'disabled' : ''}>Send Aid ($100)</button>` : ''}
      </div>
    `;
    row.querySelector('.btn-war')?.addEventListener('click', () => {
      engine.declareWarOn(n.id);
      openDiplomacyModal();
      refreshUI();
    });
    row.querySelector('.btn-aid')?.addEventListener('click', () => {
      engine.sendAidTo(n.id);
      openDiplomacyModal();
      refreshUI();
    });
    hqModalBody.appendChild(row);
  });
  hqModal.classList.remove('hidden');
}

btnTech.onclick = openTechModal;
btnGenerals.onclick = () => openGeneralsModal(engine.getSelectedUnit()?.id || null);
btnDiplomacy.onclick = openDiplomacyModal;
btnCloseHq.onclick = () => hqModal.classList.add('hidden');

// Mouse & Touch Controls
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
  const preview = engine.getCombatPreview(h.q, h.r);
  if (preview) {
    combatTooltip.classList.remove('hidden');
    combatTooltip.style.left = `${e.offsetX + 14}px`;
    combatTooltip.style.top = `${e.offsetY + 14}px`;
    combatTooltip.innerHTML = `
      <div style="font-weight:700; color:#ffd54f; margin-bottom:4px;">COMBAT FORECAST</div>
      ${preview.expectedDefenderLoss > 0 ? `<div>Unit Loss: <strong style="color:#ff5252">~${preview.expectedDefenderLoss} HP</strong></div>` : ''}
      ${preview.expectedCityDamage > 0 ? `<div>City Siege: <strong style="color:#ffb74d">~${preview.expectedCityDamage} HP</strong></div>` : ''}
      <div>Counter: <strong>${preview.isCounterFireBlocked ? '0' : `~${preview.expectedAttackerLoss} HP`}</strong></div>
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

  if (engine.state.activeAirMission) {
    engine.executeAirMission(h.q, h.r);
    refreshUI();
    return;
  }

  const selected = engine.getSelectedUnit();
  const clickedUnit = getUnitAt(engine.state, h.q, h.r);

  if (selected && selected.nation === engine.state.playerNation) {
    if (engine.attackHex(selected, h.q, h.r)) {
      combatTooltip.classList.add('hidden');
      refreshUI();
      return;
    }
    if (!clickedUnit && engine.moveUnit(selected, h.q, h.r)) {
      engine.state.selectedHex = h;
      refreshUI();
      return;
    }
  }

  sound.playClick();
  engine.state.selectedHex = h;
  if (clickedUnit && isHexVisibleToPlayer(engine.state, h)) {
    engine.state.selectedUnitId = clickedUnit.id;
  } else {
    engine.state.selectedUnitId = null;
  }
  refreshUI();
}

window.addEventListener('mouseup', (e) => {
  if (!isDragging) return;
  isDragging = false;
  if (dragMoved || e.target !== canvas) return;
  handleCanvasTap(e.clientX, e.clientY);
});

// Touch Controls
let touchStartDist = 0;
let touchStartZoom = 1;
let lastTouchX = 0;
let lastTouchY = 0;

canvas.addEventListener('touchstart', (e) => {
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
    touchStartDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    touchStartZoom = renderer.zoom;
  }
}, { passive: true });

canvas.addEventListener('touchmove', (e) => {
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
    const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    renderer.zoom = Math.max(0.5, Math.min(1.8, touchStartZoom * (dist / touchStartDist)));
  }
}, { passive: false });

canvas.addEventListener('touchend', (e) => {
  if (e.touches.length === 0) {
    if (isDragging && !dragMoved) handleCanvasTap(lastTouchX, lastTouchY);
    isDragging = false;
    touchStartDist = 0;
  }
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  renderer.zoom = Math.max(0.5, Math.min(1.8, renderer.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
});

minimap.addEventListener('click', (e) => {
  const rect = minimap.getBoundingClientRect();
  const q = Math.floor(((e.clientX - rect.left) / minimap.width) * engine.state.width);
  const r = Math.floor(((e.clientY - rect.top) / minimap.height) * engine.state.height);
  const p = hexToPixel(q, r, HEX_SIZE);
  renderer.camX = canvas.width / 2 - p.x * renderer.zoom;
  renderer.camY = canvas.height / 2 - p.y * renderer.zoom;
});

btnFow.onclick = () => {
  engine.state.enableFogOfWar = !engine.state.enableFogOfWar;
  updateFogOfWar(engine.state);
  refreshUI();
};
btnMute.onclick = () => {
  sound.muted = !sound.muted;
  btnMute.textContent = sound.muted ? 'Muted' : 'Audio';
};
btnSave.onclick = () => {
  engine.saveToLocalStorage();
  engine.addLog('system', 'system', 'Conquest saved.');
  refreshUI();
};
btnLoad.onclick = () => {
  if (engine.loadFromLocalStorage()) {
    populateSelectors();
    refreshUI();
  }
};
btnCancelAir.onclick = () => {
  engine.state.activeAirMission = null;
  refreshUI();
};
btnZoomIn.onclick = () => (renderer.zoom = Math.min(1.8, renderer.zoom + 0.15));
btnZoomOut.onclick = () => (renderer.zoom = Math.max(0.5, renderer.zoom - 0.15));
btnCenter.onclick = () => {
  renderer.zoom = 0.85;
  renderer.centerOnMap();
};

scenarioSelect.onchange = () => {
  if (isAiRunning) return;
  engine.loadScenario(scenarioSelect.value, nationSelect.value as NationId);
  populateNationSelector();
  renderer.centerOnMap();
  refreshUI();
};
nationSelect.onchange = () => {
  if (isAiRunning) return;
  engine.loadScenario(scenarioSelect.value, nationSelect.value as NationId);
  renderer.centerOnMap();
  refreshUI();
};
btnRestart.onclick = () => {
  engine.loadScenario(engine.state.scenarioId, engine.state.playerNation);
  renderer.centerOnMap();
  refreshUI();
};

btnEndTurn.onclick = async () => {
  if (isAiRunning || engine.state.winner) return;
  isAiRunning = true;
  sound.playClick();

  for (const nid of engine.state.turnOrder) {
    if (nid === engine.state.playerNation || engine.state.winner) continue;
    engine.startNationTurn(nid);
    refreshUI();
    await runAITurnForNation(engine, nid, () => refreshUI());
  }

  if (!engine.state.winner) {
    engine.startNationTurn(engine.state.playerNation);
  }
  isAiRunning = false;
  refreshUI();
};

window.addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F') {
    engine.state.enableFogOfWar = !engine.state.enableFogOfWar;
    updateFogOfWar(engine.state);
    refreshUI();
  } else if (e.key === 'Escape') {
    engine.state.activeAirMission = null;
    engine.state.selectedUnitId = null;
    refreshUI();
  } else if (e.key === 'ArrowLeft' || e.key === 'a') renderer.camX += 35;
  else if (e.key === 'ArrowRight' || e.key === 'd') renderer.camX -= 35;
  else if (e.key === 'ArrowUp' || e.key === 'w') renderer.camY += 35;
  else if (e.key === 'ArrowDown' || e.key === 's') renderer.camY -= 35;
});

refreshUI();
