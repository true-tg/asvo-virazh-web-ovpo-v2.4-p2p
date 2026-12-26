/**
 * ============================================================================
 * СИСТЕМА МОНІТОРИНГУ // НАВЧАЛЬНИЙ СТЕНД
 * Етап 3: Модуль інтерактивного пульта оператора та інструментів навігації
 * ============================================================================
 */

(function (global) {
    'use strict';

    const TYPE_DEFAULTS = {
        uav: { label: 'БПЛА', speed: 185, altitude: 1200 },
        missile: { label: 'Ракета', speed: 850, altitude: 180 },
        aircraft: { label: 'Авіація', speed: 600, altitude: 6200 },
        kab: { label: 'КАБ / Аеростат', speed: 600, altitude: 4500 }
    };

    const STATUS_LABELS = {
        active: 'В повітрі (Активна)',
        priority: 'Пріоритетна загроза',
        friendly: 'Заборона роботи (Свій)',
        destroyed: 'Ціль знищена / втрачена'
    };

    const RULER_SOURCE = 'ruler-source';
    const RULER_LINE_LAYER = 'ruler-line-layer';
    const RULER_POINTS_LAYER = 'ruler-points-layer';

    const DRAFT_SOURCE = 'draft-target-source';
    const DRAFT_LINE_LAYER = 'draft-target-line-layer';
    const DRAFT_POINT_LAYER = 'draft-target-point-layer';

    let mapInstance = null;
    let isOperatorPage = false;

    // Стан режимів
    let activeTool = null; // null | 'add-target' | 'ruler'
    let draftState = { step: 0, startLngLat: null, endLngLat: null, heading: 0, type: 'uav' };
    let rulerState = { step: 0, pointA: null, pointB: null };
    let rulerPopup = null;
    let draftPopup = null;
    let selectedTargetId = null;
    let scoreboardFilter = 'all';
    let scoreboardTimer = null;

    /**
     * Обчислює початковий азимут (0-359°) між двома точками
     */
    function calculateBearing(lat1, lng1, lat2, lng2) {
        const toRad = global.MathPhysics.toRad;
        const toDeg = global.MathPhysics.toDeg;
        const φ1 = toRad(lat1);
        const φ2 = toRad(lat2);
        const Δλ = toRad(lng2 - lng1);

        const y = Math.sin(Δλ) * Math.cos(φ2);
        const x = Math.cos(φ1) * Math.sin(φ2) -
            Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
        const θ = Math.atan2(y, x);
        return global.MathPhysics.normalizeHeading(toDeg(θ));
    }

    /**
     * Повертає наступний вільний 4-значний тактичний номер (напр. 0105)
     */
    function getNextTargetNumber() {
        const targets = global.TargetsRenderer ? global.TargetsRenderer.getTargets() : [];
        let maxNum = 100;
        targets.forEach((t) => {
            const parsed = parseInt(String(t.id).replace(/\D/g, ''), 10);
            if (!Number.isNaN(parsed) && parsed > maxNum) {
                maxNum = parsed;
            }
        });
        return `№${String(maxNum + 1).padStart(4, '0')}`;
    }

    /**
     * Додає або оновлює допоміжні шари для лінійки та чернетки нової цілі
     */
    function ensureOverlayLayers(map) {
        if (!map.getSource(RULER_SOURCE)) {
            map.addSource(RULER_SOURCE, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] }
            });
        }
        if (!map.getLayer(RULER_LINE_LAYER)) {
            map.addLayer({
                id: RULER_LINE_LAYER,
                type: 'line',
                source: RULER_SOURCE,
                filter: ['==', '$type', 'LineString'],
                paint: {
                    'line-color': '#f59e0b',
                    'line-width': 2.2,
                    'line-dasharray': [2, 2]
                }
            });
        }
        if (!map.getLayer(RULER_POINTS_LAYER)) {
            map.addLayer({
                id: RULER_POINTS_LAYER,
                type: 'circle',
                source: RULER_SOURCE,
                filter: ['==', '$type', 'Point'],
                paint: {
                    'circle-radius': 5,
                    'circle-color': '#f59e0b',
                    'circle-stroke-width': 2,
                    'circle-stroke-color': '#ffffff'
                }
            });
        }

        if (!map.getSource(DRAFT_SOURCE)) {
            map.addSource(DRAFT_SOURCE, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] }
            });
        }
        if (!map.getLayer(DRAFT_LINE_LAYER)) {
            map.addLayer({
                id: DRAFT_LINE_LAYER,
                type: 'line',
                source: DRAFT_SOURCE,
                filter: ['==', '$type', 'LineString'],
                paint: {
                    'line-color': '#0969da',
                    'line-width': 2,
                    'line-dasharray': [3, 3]
                }
            });
        }
        if (!map.getLayer(DRAFT_POINT_LAYER)) {
            map.addLayer({
                id: DRAFT_POINT_LAYER,
                type: 'circle',
                source: DRAFT_SOURCE,
                filter: ['==', '$type', 'Point'],
                paint: {
                    'circle-radius': 6,
                    'circle-color': '#0969da',
                    'circle-stroke-width': 2,
                    'circle-stroke-color': '#ffffff'
                }
            });
        }
    }

    /**
     * Перемикає активний інструмент ('add-target', 'ruler' або null)
     */
    function setActiveTool(tool) {
        if (activeTool === tool) {
            tool = null;
        }

        // Якщо вимикаємо лінійку — очищаємо вимір
        if (activeTool === 'ruler' && tool !== 'ruler') {
            clearRuler();
        }
        // Якщо вимикаємо додавання цілі — очищаємо чернетку
        if (activeTool === 'add-target' && tool !== 'add-target') {
            clearDraft();
            closeInspector();
        }

        activeTool = tool;
        if (mapInstance) {
            mapInstance.getCanvas().style.cursor = tool ? 'crosshair' : '';
        }

        const addBtn = document.getElementById('btn-add-target');
        if (addBtn) addBtn.classList.toggle('tool-btn--selected', activeTool === 'add-target');

        const rulerBtn = document.getElementById('btn-ruler-toggle');
        if (rulerBtn) rulerBtn.classList.toggle('hud-btn--active', activeTool === 'ruler');

        const rulerSideBtn = document.getElementById('btn-ruler-sidebar');
        if (rulerSideBtn) rulerSideBtn.classList.toggle('tool-btn--selected', activeTool === 'ruler');

        if (activeTool === 'add-target') {
            draftState = { step: 0, startLngLat: null, endLngLat: null, heading: 0, type: 'uav' };
            if (global.TargetsRenderer) global.TargetsRenderer.setSelectedTarget(null);
            selectedTargetId = null;
        }
    }

    /**
     * Очищає візуалізацію лінійки
     */
    function clearRuler() {
        rulerState = { step: 0, pointA: null, pointB: null };
        if (rulerPopup) {
            rulerPopup.remove();
            rulerPopup = null;
        }
        if (mapInstance && mapInstance.getSource(RULER_SOURCE)) {
            mapInstance.getSource(RULER_SOURCE).setData({ type: 'FeatureCollection', features: [] });
        }
    }

    /**
     * Оновлює лінію та підказку лінійки
     */
    function renderRuler(ptA, ptB) {
        if (!mapInstance || !mapInstance.getSource(RULER_SOURCE)) return;
        const features = [];
        if (ptA) {
            features.push({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [ptA.lng, ptA.lat] }
            });
        }
        if (ptA && ptB) {
            features.push({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [ptB.lng, ptB.lat] }
            });
            features.push({
                type: 'Feature',
                geometry: {
                    type: 'LineString',
                    coordinates: [[ptA.lng, ptA.lat], [ptB.lng, ptB.lat]]
                }
            });

            const distKm = global.MathPhysics.haversineDistanceKm(ptA.lat, ptA.lng, ptB.lat, ptB.lng);
            const fwdAz = Math.round(calculateBearing(ptA.lat, ptA.lng, ptB.lat, ptB.lng));
            const revAz = (fwdAz + 180) % 360;
            const midLng = (ptA.lng + ptB.lng) / 2;
            const midLat = (ptA.lat + ptB.lat) / 2;

            const html = `
                <div class="ruler-badge mono">
                    <div><strong>${distKm.toFixed(1)} км</strong></div>
                    <div>Прям: ${fwdAz}° • Звор: ${revAz}°</div>
                </div>
            `;

            if (!rulerPopup) {
                rulerPopup = new maplibregl.Popup({
                    closeButton: false,
                    closeOnClick: false,
                    className: 'osint-mini-popup'
                }).addTo(mapInstance);
            }
            rulerPopup.setLngLat([midLng, midLat]).setHTML(html);
        }

        mapInstance.getSource(RULER_SOURCE).setData({
            type: 'FeatureCollection',
            features
        });
    }

    /**
     * Очищає чернетку нової цілі
     */
    function clearDraft() {
        draftState = { step: 0, startLngLat: null, endLngLat: null, heading: 0, type: 'uav' };
        if (draftPopup) {
            draftPopup.remove();
            draftPopup = null;
        }
        if (mapInstance && mapInstance.getSource(DRAFT_SOURCE)) {
            mapInstance.getSource(DRAFT_SOURCE).setData({ type: 'FeatureCollection', features: [] });
        }
    }

    /**
     * Оновлює чернетку лінії курсу на карті
     */
    function renderDraft(startPt, endPt) {
        if (!mapInstance || !mapInstance.getSource(DRAFT_SOURCE)) return;
        const features = [];
        if (startPt) {
            features.push({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [startPt.lng, startPt.lat] }
            });
        }
        if (startPt && endPt) {
            features.push({
                type: 'Feature',
                geometry: {
                    type: 'LineString',
                    coordinates: [[startPt.lng, startPt.lat], [endPt.lng, endPt.lat]]
                }
            });
            const heading = Math.round(calculateBearing(startPt.lat, startPt.lng, endPt.lat, endPt.lng));
            draftState.heading = heading;

            const headingInput = document.getElementById('inp-target-heading');
            if (headingInput) headingInput.value = heading;

            const html = `<div class="ruler-badge mono">Курс: <strong>${heading}°</strong></div>`;
            if (!draftPopup) {
                draftPopup = new maplibregl.Popup({
                    closeButton: false,
                    closeOnClick: false,
                    offset: 10,
                    className: 'osint-mini-popup'
                }).addTo(mapInstance);
            }
            draftPopup.setLngLat([endPt.lng, endPt.lat]).setHTML(html);
        }

        mapInstance.getSource(DRAFT_SOURCE).setData({
            type: 'FeatureCollection',
            features
        });
    }

    /**
     * Закриває праву панель-інспектор
     */
    function closeInspector() {
        const panel = document.getElementById('operator-inspector');
        if (panel) panel.classList.add('hidden');
        selectedTargetId = null;
        if (global.TargetsRenderer) {
            global.TargetsRenderer.setSelectedTarget(null);
        }
    }

    /**
     * Відкриває інспектор для створення нової цілі
     */
    function openCreateInspector(startLngLat, initialHeading) {
        const panel = document.getElementById('operator-inspector');
        if (!panel) return;

        const nextId = getNextTargetNumber();
        const def = TYPE_DEFAULTS[draftState.type] || TYPE_DEFAULTS.uav;

        panel.innerHTML = `
            <div class="inspector-header">
                <span class="inspector-title">Створення повітряного об'єкта</span>
                <button type="button" class="inspector-close" id="btn-inspector-close" aria-label="Закрити">&times;</button>
            </div>
            <div class="inspector-body">
                <div class="form-row">
                    <label for="inp-target-id">Тактичний номер</label>
                    <input type="text" id="inp-target-id" class="hud-input mono" value="${nextId}">
                </div>

                <div class="form-row">
                    <label>Тип цілі</label>
                    <div class="type-selector-grid">
                        <button type="button" class="type-chip ${draftState.type === 'uav' ? 'active' : ''}" data-type="uav">БПЛА</button>
                        <button type="button" class="type-chip ${draftState.type === 'missile' ? 'active' : ''}" data-type="missile">Ракета</button>
                        <button type="button" class="type-chip ${draftState.type === 'aircraft' ? 'active' : ''}" data-type="aircraft">Авіація</button>
                        <button type="button" class="type-chip ${draftState.type === 'kab' ? 'active' : ''}" data-type="kab">КАБ</button>
                    </div>
                </div>

                <div class="form-grid-2">
                    <div class="form-row">
                        <label for="inp-target-count">Склад (к-сть)</label>
                        <input type="number" id="inp-target-count" class="hud-input mono" min="1" max="50" value="1">
                    </div>
                    <div class="form-row">
                        <label for="inp-target-heading">Курс (°)</label>
                        <input type="number" id="inp-target-heading" class="hud-input mono" min="0" max="359" value="${Math.round(initialHeading)}">
                    </div>
                </div>

                <div class="form-grid-2">
                    <div class="form-row">
                        <label for="inp-target-alt">Висота (м)</label>
                        <input type="number" id="inp-target-alt" class="hud-input mono" min="0" step="50" value="${def.altitude}">
                    </div>
                    <div class="form-row">
                        <label for="inp-target-speed">Швидкість (км/год)</label>
                        <input type="number" id="inp-target-speed" class="hud-input mono" min="0" step="5" value="${def.speed}">
                    </div>
                </div>

                <div class="form-hint mono">
                    Точка: ${startLngLat.lat.toFixed(4)}° N, ${startLngLat.lng.toFixed(4)}° E
                </div>

                <div class="inspector-actions">
                    <button type="button" class="tool-btn tool-btn--active" id="btn-create-confirm">Видати на планшет</button>
                    <button type="button" class="tool-btn tool-btn--danger" id="btn-create-cancel">Скасувати</button>
                </div>
            </div>
        `;

        panel.classList.remove('hidden');

        document.getElementById('btn-inspector-close').addEventListener('click', () => {
            clearDraft();
            setActiveTool(null);
        });

        document.getElementById('btn-create-cancel').addEventListener('click', () => {
            clearDraft();
            setActiveTool(null);
        });

        panel.querySelectorAll('.type-chip').forEach((btn) => {
            btn.addEventListener('click', () => {
                panel.querySelectorAll('.type-chip').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                const t = btn.getAttribute('data-type');
                draftState.type = t;
                const d = TYPE_DEFAULTS[t];
                if (d) {
                    document.getElementById('inp-target-alt').value = d.altitude;
                    document.getElementById('inp-target-speed').value = d.speed;
                }
            });
        });

        document.getElementById('btn-create-confirm').addEventListener('click', () => {
            const idVal = document.getElementById('inp-target-id').value.trim() || nextId;
            const countVal = Math.max(1, parseInt(document.getElementById('inp-target-count').value, 10) || 1);
            const headingVal = global.MathPhysics.normalizeHeading(parseFloat(document.getElementById('inp-target-heading').value) || 0);
            const altVal = Math.max(0, parseInt(document.getElementById('inp-target-alt').value, 10) || 0);
            const speedVal = Math.max(0, parseInt(document.getElementById('inp-target-speed').value, 10) || 0);

            const now = Date.now();
            const detectedStr = new Intl.DateTimeFormat('uk-UA', {
                timeZone: 'Europe/Kyiv',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false
            }).format(new Date(now));

            const newTarget = {
                id: idVal.startsWith('№') ? idVal : `№${idVal}`,
                type: draftState.type,
                count: countVal,
                lat: startLngLat.lat,
                lng: startLngLat.lng,
                origin: [startLngLat.lng, startLngLat.lat],
                waypoints: [[startLngLat.lng, startLngLat.lat]],
                speed: speedVal,
                heading: headingVal,
                altitude: altVal,
                status: 'active',
                updatedAt: now,
                detectedAt: detectedStr
            };

            if (global.TargetsRenderer) {
                global.TargetsRenderer.addTarget(newTarget);
            }

            clearDraft();
            setActiveTool(null);
            renderScoreboard();
        });
    }

    /**
     * Відкриває інспектор для редагування активної цілі в польоті
     */
    function openEditInspector(targetId) {
        if (!isOperatorPage || !global.TargetsRenderer) return;
        const target = global.TargetsRenderer.getTargetById(targetId);
        if (!target) return;

        selectedTargetId = targetId;
        global.TargetsRenderer.setSelectedTarget(targetId);

        const panel = document.getElementById('operator-inspector');
        if (!panel) return;

        const currentPos = global.MathPhysics.calculateCurrentPosition(target, Date.now());
        const typeLabel = TYPE_DEFAULTS[target.type] ? TYPE_DEFAULTS[target.type].label : target.type;

        panel.innerHTML = `
            <div class="inspector-header">
                <span class="inspector-title">Управління ціллю ${target.id}</span>
                <button type="button" class="inspector-close" id="btn-inspector-close" aria-label="Закрити">&times;</button>
            </div>
            <div class="inspector-body">
                <div class="form-hint mono">
                    Тип: <strong>${typeLabel}</strong> • Склад: <strong>${target.count || 1}</strong><br>
                    Поз: ${currentPos[1].toFixed(4)}° N, ${currentPos[0].toFixed(4)}° E
                </div>

                <div class="form-grid-2">
                    <div class="form-row">
                        <label for="edit-heading">Новий курс (°)</label>
                        <input type="number" id="edit-heading" class="hud-input mono" min="0" max="359" value="${Math.round(target.heading)}">
                    </div>
                    <div class="form-row">
                        <label for="edit-speed">Швидкість (км/год)</label>
                        <input type="number" id="edit-speed" class="hud-input mono" min="0" step="5" value="${target.speed}">
                    </div>
                </div>

                <div class="form-grid-2">
                    <div class="form-row">
                        <label for="edit-alt">Висота (м)</label>
                        <input type="number" id="edit-alt" class="hud-input mono" min="0" step="50" value="${target.altitude}">
                    </div>
                    <div class="form-row">
                        <label for="edit-count">Склад</label>
                        <input type="number" id="edit-count" class="hud-input mono" min="1" max="50" value="${target.count || 1}">
                    </div>
                </div>

                <div class="form-row">
                    <label for="edit-status">Статус цілі</label>
                    <select id="edit-status" class="hud-input">
                        <option value="active" ${target.status === 'active' || !target.status ? 'selected' : ''}>${STATUS_LABELS.active}</option>
                        <option value="priority" ${target.status === 'priority' ? 'selected' : ''}>${STATUS_LABELS.priority}</option>
                        <option value="friendly" ${target.status === 'friendly' ? 'selected' : ''}>${STATUS_LABELS.friendly}</option>
                        <option value="destroyed">Ціль знищена / втрачена</option>
                    </select>
                </div>

                <div class="inspector-actions">
                    <button type="button" class="tool-btn tool-btn--active" id="btn-edit-apply">Застосувати зміни</button>
                    <button type="button" class="tool-btn tool-btn--danger" id="btn-edit-delete">Видалити ціль</button>
                </div>
            </div>
        `;

        panel.classList.remove('hidden');

        document.getElementById('btn-inspector-close').addEventListener('click', closeInspector);

        document.getElementById('btn-edit-apply').addEventListener('click', () => {
            const newStatus = document.getElementById('edit-status').value;
            if (newStatus === 'destroyed') {
                console.log(`[ЛОГ] ${new Date().toISOString()} — Ціль ${target.id} знищена / втрачена.`);
                global.TargetsRenderer.removeTarget(target.id);
                closeInspector();
                renderScoreboard();
                return;
            }

            const newHeading = global.MathPhysics.normalizeHeading(parseFloat(document.getElementById('edit-heading').value) || 0);
            const newSpeed = Math.max(0, parseInt(document.getElementById('edit-speed').value, 10) || 0);
            const newAlt = Math.max(0, parseInt(document.getElementById('edit-alt').value, 10) || 0);
            const newCount = Math.max(1, parseInt(document.getElementById('edit-count').value, 10) || 1);

            global.TargetsRenderer.updateTargetWithWaypoint(target.id, {
                heading: newHeading,
                speed: newSpeed,
                altitude: newAlt,
                count: newCount,
                status: newStatus
            });

            renderScoreboard();
            openEditInspector(target.id);
        });

        document.getElementById('btn-edit-delete').addEventListener('click', () => {
            global.TargetsRenderer.removeTarget(target.id);
            closeInspector();
            renderScoreboard();
        });
    }

    /**
     * Відображає / оновлює висувне «Табло характеристик цілей»
     */
    function renderScoreboard() {
        const tbody = document.getElementById('scoreboard-tbody');
        if (!tbody || !global.TargetsRenderer) return;

        const now = Date.now();
        let targets = global.TargetsRenderer.getTargets();
        if (scoreboardFilter !== 'all') {
            targets = targets.filter((t) => t.type === scoreboardFilter);
        }

        if (targets.length === 0) {
            tbody.innerHTML = `<tr><td colspan="8" class="scoreboard-empty">Немає активних цілей для відображення</td></tr>`;
            return;
        }

        tbody.innerHTML = targets.map((t) => {
            const pos = global.MathPhysics.calculateCurrentPosition(t, now);
            const typeLabel = TYPE_DEFAULTS[t.type] ? TYPE_DEFAULTS[t.type].label : t.type;
            const statusKey = t.status || 'active';
            const statusText = statusKey === 'priority'
                ? 'Пріоритет'
                : statusKey === 'friendly'
                    ? 'Свій'
                    : 'Активна';
            const isSelected = t.id === selectedTargetId ? 'selected' : '';

            return `
                <tr class="${isSelected}" data-target-id="${t.id}">
                    <td class="mono"><strong>${t.id}</strong></td>
                    <td>${typeLabel}</td>
                    <td class="mono">${t.count || 1}</td>
                    <td class="mono">${t.altitude}</td>
                    <td class="mono">${t.speed}</td>
                    <td class="mono">${Math.round(t.heading)}°</td>
                    <td class="mono">${pos[1].toFixed(3)}°N ${pos[0].toFixed(3)}°E</td>
                    <td><span class="status-pill status-pill--${statusKey}">${statusText}</span></td>
                </tr>
            `;
        }).join('');

        tbody.querySelectorAll('tr[data-target-id]').forEach((row) => {
            row.addEventListener('click', () => {
                const id = row.getAttribute('data-target-id');
                const target = global.TargetsRenderer.getTargetById(id);
                if (!target) return;
                const pos = global.MathPhysics.calculateCurrentPosition(target, Date.now());
                mapInstance.flyTo({ center: pos, zoom: Math.max(mapInstance.getZoom(), 7.5), duration: 750 });
                openEditInspector(id);
                renderScoreboard();
            });
        });
    }

    /**
     * Перемикає видимість табло цілей
     */
    function toggleScoreboard() {
        const panel = document.getElementById('targets-scoreboard');
        const btn = document.getElementById('btn-toggle-scoreboard');
        if (!panel) return;

        const isHidden = panel.classList.toggle('hidden');
        if (btn) btn.classList.toggle('tool-btn--selected', !isHidden);

        if (!isHidden) {
            renderScoreboard();
            if (!scoreboardTimer) {
                scoreboardTimer = setInterval(renderScoreboard, 1000);
            }
        } else if (scoreboardTimer) {
            clearInterval(scoreboardTimer);
            scoreboardTimer = null;
        }
    }

    /**
     * Ініціалізація модуля
     */
    function init(map) {
        mapInstance = map;
        isOperatorPage = document.body.classList.contains('page-operator');

        map.on('style.load', () => {
            ensureOverlayLayers(map);
        });
        if (map.isStyleLoaded()) {
            ensureOverlayLayers(map);
        }

        // Обробка руху миші для лінійки та чернетки курсу
        map.on('mousemove', (e) => {
            if (activeTool === 'ruler' && rulerState.step === 1 && rulerState.pointA) {
                renderRuler(rulerState.pointA, e.lngLat);
            } else if (activeTool === 'add-target' && draftState.step === 1 && draftState.startLngLat) {
                renderDraft(draftState.startLngLat, e.lngLat);
            }
        });

        // Обробка кліків по карті
        map.on('click', (e) => {
            if (activeTool === 'ruler') {
                if (rulerState.step === 0 || rulerState.step === 2) {
                    clearRuler();
                    rulerState.step = 1;
                    rulerState.pointA = e.lngLat;
                    renderRuler(rulerState.pointA, null);
                } else if (rulerState.step === 1) {
                    rulerState.step = 2;
                    rulerState.pointB = e.lngLat;
                    renderRuler(rulerState.pointA, rulerState.pointB);
                }
                return;
            }

            if (activeTool === 'add-target' && isOperatorPage) {
                if (draftState.step === 0) {
                    draftState.step = 1;
                    draftState.startLngLat = e.lngLat;
                    renderDraft(draftState.startLngLat, null);
                    openCreateInspector(draftState.startLngLat, 0);
                } else if (draftState.step === 1) {
                    draftState.step = 2;
                    draftState.endLngLat = e.lngLat;
                    renderDraft(draftState.startLngLat, draftState.endLngLat);
                }
            }
        });

        // Кнопки верхнього HUD
        const rulerBtn = document.getElementById('btn-ruler-toggle');
        if (rulerBtn) {
            rulerBtn.addEventListener('click', () => setActiveTool('ruler'));
        }

        if (isOperatorPage) {
            const addBtn = document.getElementById('btn-add-target');
            if (addBtn) {
                addBtn.addEventListener('click', () => setActiveTool('add-target'));
            }

            const rulerSideBtn = document.getElementById('btn-ruler-sidebar');
            if (rulerSideBtn) {
                rulerSideBtn.addEventListener('click', () => setActiveTool('ruler'));
            }

            const scoreboardBtn = document.getElementById('btn-toggle-scoreboard');
            if (scoreboardBtn) {
                scoreboardBtn.addEventListener('click', toggleScoreboard);
            }

            const closeScoreboardBtn = document.getElementById('btn-close-scoreboard');
            if (closeScoreboardBtn) {
                closeScoreboardBtn.addEventListener('click', toggleScoreboard);
            }

            const filterSelect = document.getElementById('scoreboard-filter');
            if (filterSelect) {
                filterSelect.addEventListener('change', (e) => {
                    scoreboardFilter = e.target.value;
                    renderScoreboard();
                });
            }
        }
    }

    global.OperatorControls = {
        init,
        openEditInspector,
        renderScoreboard,
        setActiveTool,
        isToolActive: () => activeTool !== null
    };
})(window);
