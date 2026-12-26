/**
 * ============================================================================
 * СИСТЕМА МОНІТОРИНГУ // НАВЧАЛЬНИЙ СТЕНД
 * Файл: js/targets-renderer.js
 * ============================================================================
 */

(function (global) {
    'use strict';

    const ICON_CONFIG = {
        kab: { url: 'assets/icons/kab.png', label: 'КАБ', color: '#d97706' },
        aircraft: { url: 'assets/icons/aircraft.png', label: 'Авіація', color: '#0284c7' },
        uav: { url: 'assets/icons/uav.png', label: 'БПЛА', color: '#dc2626' },
        missile: { url: 'assets/icons/missile.png', label: 'Ракета', color: '#b91c1c' }
    };

    const SOURCES = {
        history: 'targets-history-source',
        vector: 'targets-vector-source',
        points: 'targets-points-source'
    };

    const LAYERS = {
        history: 'targets-history-layer',
        vector: 'targets-vector-layer',
        priorityRing: 'targets-priority-ring-layer',
        selectedRing: 'targets-selected-ring-layer',
        icons: 'targets-icons-layer',
        labels: 'targets-labels-layer'
    };

    let mapInstance = null;
    let activeTargets = [];
    let selectedTargetId = null;
    let labelsVisible = true;
    let animationTimer = null;
    let selectedPopup = null;
    let iconsLoaded = false;

    function createFallbackIcon(type) {
        const size = 48;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, size, size);
        ctx.save();
        ctx.translate(size / 2, size / 2);
        ctx.strokeStyle = '#1f2937';
        ctx.fillStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.lineJoin = 'round';

        if (type === 'kab') {
            ctx.beginPath();
            ctx.ellipse(0, -4, 6, 13, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillRect(-4, 9, 8, 7);
            ctx.strokeRect(-4, 9, 8, 7);
        } else if (type === 'aircraft') {
            ctx.beginPath();
            ctx.moveTo(0, -18);
            ctx.lineTo(4, -5);
            ctx.lineTo(17, 4);
            ctx.lineTo(17, 8);
            ctx.lineTo(4, 3);
            ctx.lineTo(4, 12);
            ctx.lineTo(9, 16);
            ctx.lineTo(9, 19);
            ctx.lineTo(0, 16);
            ctx.lineTo(-9, 19);
            ctx.lineTo(-9, 16);
            ctx.lineTo(-4, 12);
            ctx.lineTo(-4, 3);
            ctx.lineTo(-17, 8);
            ctx.lineTo(-17, 4);
            ctx.lineTo(-4, -5);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (type === 'uav') {
            ctx.beginPath();
            ctx.moveTo(0, -16);
            ctx.lineTo(3, -8);
            ctx.lineTo(15, 11);
            ctx.lineTo(0, 7);
            ctx.lineTo(-15, 11);
            ctx.lineTo(-3, -8);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else {
            ctx.beginPath();
            ctx.moveTo(0, -19);
            ctx.lineTo(3, -10);
            ctx.lineTo(3, 1);
            ctx.lineTo(11, 8);
            ctx.lineTo(3, 9);
            ctx.lineTo(6, 16);
            ctx.lineTo(0, 13);
            ctx.lineTo(-6, 16);
            ctx.lineTo(-3, 9);
            ctx.lineTo(-11, 8);
            ctx.lineTo(-3, 1);
            ctx.lineTo(-3, -10);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }

        ctx.restore();
        return ctx.getImageData(0, 0, size, size);
    }

    async function loadAllIcons(map) {
        const entries = Object.entries(ICON_CONFIG);
        await Promise.all(
            entries.map(async ([key, cfg]) => {
                if (map.hasImage(key)) return;
                try {
                    const response = await map.loadImage(cfg.url);
                    if (response && response.data && !map.hasImage(key)) {
                        map.addImage(key, response.data);
                    }
                } catch (_) {
                    if (!map.hasImage(key)) {
                        map.addImage(key, createFallbackIcon(key));
                    }
                }
            })
        );
        iconsLoaded = true;
    }

    function getThemeColors() {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        return {
            historyLine: isDark ? 'rgba(88, 166, 255, 0.72)' : 'rgba(9, 105, 218, 0.65)',
            vectorLine: isDark ? 'rgba(248, 113, 113, 0.85)' : 'rgba(220, 38, 38, 0.8)',
            labelText: isDark ? '#e6edf3' : '#1a1f26',
            labelHalo: isDark ? 'rgba(11, 15, 20, 0.92)' : 'rgba(255, 255, 255, 0.94)'
        };
    }

    function buildGeoJsonData(now) {
        const historyFeatures = [];
        const vectorFeatures = [];
        const pointFeatures = [];

        activeTargets.forEach((target) => {
            const currentPos = global.MathPhysics.calculateCurrentPosition(target, now);
            const vectorLine = global.MathPhysics.calculateExtrapolationLine(target, 5, now);

            const originPos = Array.isArray(target.origin)
                ? target.origin
                : [target.lng, target.lat];

            // Підтримка масиву waypoints для реальних зламів траєкторії при повороті
            let pathCoords;
            if (Array.isArray(target.waypoints) && target.waypoints.length > 0) {
                pathCoords = [...target.waypoints, currentPos];
            } else {
                pathCoords = [originPos, currentPos];
            }

            const status = target.status || 'active';

            historyFeatures.push({
                type: 'Feature',
                properties: { id: target.id, type: target.type, status },
                geometry: { type: 'LineString', coordinates: pathCoords }
            });

            vectorFeatures.push({
                type: 'Feature',
                properties: { id: target.id, type: target.type, status },
                geometry: { type: 'LineString', coordinates: vectorLine }
            });

            const typeLabel = ICON_CONFIG[target.type] ? ICON_CONFIG[target.type].label : target.type.toUpperCase();
            const countSuffix = (target.count && target.count > 1) ? ` (x${target.count})` : '';
            const labelText = `${target.id} • ${typeLabel}${countSuffix}\nH:${target.altitude}м V:${target.speed} К:${Math.round(target.heading)}°`;

            pointFeatures.push({
                type: 'Feature',
                properties: {
                    id: target.id,
                    type: target.type,
                    typeLabel,
                    count: target.count || 1,
                    status,
                    isSelected: target.id === selectedTargetId ? 1 : 0,
                    speed: target.speed,
                    heading: target.heading,
                    altitude: target.altitude,
                    detectedAt: target.detectedAt || '',
                    lng: currentPos[0],
                    lat: currentPos[1],
                    labelText
                },
                geometry: { type: 'Point', coordinates: currentPos }
            });
        });

        return {
            history: { type: 'FeatureCollection', features: historyFeatures },
            vector: { type: 'FeatureCollection', features: vectorFeatures },
            points: { type: 'FeatureCollection', features: pointFeatures }
        };
    }

    async function ensureLayers(map) {
        await loadAllIcons(map);
        const colors = getThemeColors();
        const data = buildGeoJsonData(Date.now());

        if (!map.getSource(SOURCES.history)) {
            map.addSource(SOURCES.history, { type: 'geojson', data: data.history });
        }
        if (!map.getSource(SOURCES.vector)) {
            map.addSource(SOURCES.vector, { type: 'geojson', data: data.vector });
        }
        if (!map.getSource(SOURCES.points)) {
            map.addSource(SOURCES.points, { type: 'geojson', data: data.points });
        }

        if (!map.getLayer(LAYERS.history)) {
            map.addLayer({
                id: LAYERS.history,
                type: 'line',
                source: SOURCES.history,
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': [
                        'match',
                        ['get', 'status'],
                        'priority', '#ef4444',
                        'friendly', '#10b981',
                        colors.historyLine
                    ],
                    'line-width': 2.2
                }
            });
        }

        if (!map.getLayer(LAYERS.vector)) {
            map.addLayer({
                id: LAYERS.vector,
                type: 'line',
                source: SOURCES.vector,
                layout: { 'line-cap': 'round' },
                paint: {
                    'line-color': [
                        'match',
                        ['get', 'status'],
                        'friendly', '#10b981',
                        colors.vectorLine
                    ],
                    'line-width': 1.6,
                    'line-dasharray': [3, 3]
                }
            });
        }

        // Контур пріоритетної загрози (червоне кільце) або свій (зелений контур)
        if (!map.getLayer(LAYERS.priorityRing)) {
            map.addLayer({
                id: LAYERS.priorityRing,
                type: 'circle',
                source: SOURCES.points,
                filter: ['in', ['get', 'status'], ['literal', ['priority', 'friendly']]],
                paint: {
                    'circle-radius': 21,
                    'circle-color': 'rgba(0,0,0,0)',
                    'circle-stroke-width': 2.5,
                    'circle-stroke-color': [
                        'match',
                        ['get', 'status'],
                        'priority', '#ef4444',
                        'friendly', '#10b981',
                        'transparent'
                    ],
                    'circle-stroke-opacity': 0.9
                }
            });
        }

        // Тактичне кільце захоплення обраної цілі
        if (!map.getLayer(LAYERS.selectedRing)) {
            map.addLayer({
                id: LAYERS.selectedRing,
                type: 'circle',
                source: SOURCES.points,
                filter: ['==', ['get', 'isSelected'], 1],
                paint: {
                    'circle-radius': 26,
                    'circle-color': 'rgba(9, 105, 218, 0.12)',
                    'circle-stroke-width': 2,
                    'circle-stroke-color': '#0969da'
                }
            });
        }

        if (!map.getLayer(LAYERS.icons)) {
            map.addLayer({
                id: LAYERS.icons,
                type: 'symbol',
                source: SOURCES.points,
                layout: {
                    'icon-image': ['get', 'type'],
                    'icon-size': 0.78,
                    'icon-rotate': ['get', 'heading'],
                    'icon-rotation-alignment': 'map',
                    'icon-allow-overlap': true,
                    'icon-ignore-placement': true
                }
            });
        }

        if (!map.getLayer(LAYERS.labels)) {
            map.addLayer({
                id: LAYERS.labels,
                type: 'symbol',
                source: SOURCES.points,
                layout: {
                    'visibility': labelsVisible ? 'visible' : 'none',
                    'text-field': ['get', 'labelText'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 11,
                    'text-line-height': 1.25,
                    'text-anchor': 'left',
                    'text-offset': [1.6, 0],
                    'text-justify': 'left',
                    'text-allow-overlap': true,
                    'text-ignore-placement': true
                },
                paint: {
                    'text-color': colors.labelText,
                    'text-halo-color': colors.labelHalo,
                    'text-halo-width': 2
                }
            });
        }

        bindMapInteractions(map);
    }

    let interactionsBound = false;
    function bindMapInteractions(map) {
        if (interactionsBound) return;
        interactionsBound = true;

        map.on('mouseenter', LAYERS.icons, () => {
            if (!global.OperatorControls || !global.OperatorControls.isToolActive()) {
                map.getCanvas().style.cursor = 'pointer';
            }
        });

        map.on('mouseleave', LAYERS.icons, () => {
            if (!global.OperatorControls || !global.OperatorControls.isToolActive()) {
                map.getCanvas().style.cursor = '';
            }
        });

        map.on('click', LAYERS.icons, (e) => {
            if (global.OperatorControls && global.OperatorControls.isToolActive()) {
                return;
            }
            if (!e.features || !e.features.length) return;
            const feature = e.features[0];
            const props = feature.properties;

            // На пульті оператора відкриваємо правий інспектор керування ціллю
            if (document.body.classList.contains('page-operator') && global.OperatorControls) {
                global.OperatorControls.openEditInspector(props.id);
                return;
            }

            // На публічній мапі показуємо інформаційну картку
            const coords = feature.geometry.coordinates.slice();
            if (selectedPopup) {
                selectedPopup.remove();
            }

            const html = `
                <div class="target-popup">
                    <div class="target-popup-header">
                        <span class="target-popup-id">${props.id}</span>
                        <span class="target-popup-type">${props.typeLabel}</span>
                    </div>
                    <div class="target-popup-body mono">
                        <div><span>Координати:</span> <strong>${Number(coords[1]).toFixed(4)}° N, ${Number(coords[0]).toFixed(4)}° E</strong></div>
                        <div><span>Склад:</span> <strong>${props.count || 1}</strong></div>
                        <div><span>Висота:</span> <strong>${props.altitude} м</strong></div>
                        <div><span>Швидкість:</span> <strong>${props.speed} км/год</strong></div>
                        <div><span>Курс:</span> <strong>${Math.round(Number(props.heading))}°</strong></div>
                        <div><span>Виявлено:</span> <strong>${props.detectedAt || '—'}</strong></div>
                    </div>
                </div>
            `;

            selectedPopup = new maplibregl.Popup({
                closeButton: true,
                closeOnClick: true,
                offset: 18,
                className: 'osint-popup-container'
            })
                .setLngLat(coords)
                .setHTML(html)
                .addTo(map);
        });
    }

    function updateFrame() {
        if (!mapInstance || !iconsLoaded) return;

        const srcHistory = mapInstance.getSource(SOURCES.history);
        const srcVector = mapInstance.getSource(SOURCES.vector);
        const srcPoints = mapInstance.getSource(SOURCES.points);
        if (!srcHistory || !srcVector || !srcPoints) return;

        const data = buildGeoJsonData(Date.now());
        srcHistory.setData(data.history);
        srcVector.setData(data.vector);
        srcPoints.setData(data.points);
    }

    function startAnimationLoop() {
        if (animationTimer) return;
        animationTimer = setInterval(updateFrame, 500);
    }

    function setLabelsVisibility(visible) {
        labelsVisible = Boolean(visible);
        if (mapInstance && mapInstance.getLayer(LAYERS.labels)) {
            mapInstance.setLayoutProperty(
                LAYERS.labels,
                'visibility',
                labelsVisible ? 'visible' : 'none'
            );
        }

        const btnLabel = document.getElementById('labels-toggle-text');
        if (btnLabel) {
            btnLabel.textContent = labelsVisible ? 'Формуляри: ВКЛ' : 'Формуляри: ВИКЛ';
        }
    }

    function setTargets(targetsArray) {
        activeTargets = Array.isArray(targetsArray) ? targetsArray : [];
        if (selectedPopup && activeTargets.length === 0) {
            selectedPopup.remove();
            selectedPopup = null;
        }
        updateFrame();
        if (global.OperatorControls && typeof global.OperatorControls.renderScoreboard === 'function') {
            global.OperatorControls.renderScoreboard();
        }
    }

    function getTargets() {
        return activeTargets;
    }

    function getTargetById(id) {
        return activeTargets.find((t) => t.id === id) || null;
    }

    function addTarget(target) {
        activeTargets.push(target);
        updateFrame();
    }

    function removeTarget(id) {
        activeTargets = activeTargets.filter((t) => t.id !== id);
        if (selectedTargetId === id) {
            selectedTargetId = null;
        }
        updateFrame();
    }

    function updateTargetWithWaypoint(id, updates) {
        const target = getTargetById(id);
        if (!target) return;

        const now = Date.now();
        const currentPos = global.MathPhysics.calculateCurrentPosition(target, now);

        if (!Array.isArray(target.waypoints)) {
            const originPos = Array.isArray(target.origin) ? target.origin : [target.lng, target.lat];
            target.waypoints = [originPos];
        }
        target.waypoints.push(currentPos);

        target.lng = currentPos[0];
        target.lat = currentPos[1];
        target.updatedAt = now;

        Object.assign(target, updates);
        updateFrame();
    }

    function setSelectedTarget(id) {
        selectedTargetId = id || null;
        updateFrame();
    }

    function clearTargets() {
        selectedTargetId = null;
        setTargets([]);
    }

    function loadTestScenario() {
        const now = Date.now();
        const detectedStr = new Intl.DateTimeFormat('uk-UA', {
            timeZone: 'Europe/Kyiv',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        }).format(new Date(now));

        const testTargets = [
            {
                id: '№0101',
                type: 'uav',
                count: 2,
                status: 'active',
                lat: 51.35,
                lng: 31.30,
                origin: [31.55, 51.90],
                waypoints: [[31.55, 51.90]],
                speed: 180,
                heading: 205,
                altitude: 1200,
                updatedAt: now,
                detectedAt: detectedStr
            },
            {
                id: '№0102',
                type: 'missile',
                count: 1,
                status: 'priority',
                lat: 46.75,
                lng: 32.10,
                origin: [32.70, 46.15],
                waypoints: [[32.70, 46.15]],
                speed: 850,
                heading: 318,
                altitude: 180,
                updatedAt: now,
                detectedAt: detectedStr
            },
            {
                id: '№0103',
                type: 'kab',
                count: 1,
                status: 'active',
                lat: 49.40,
                lng: 37.35,
                origin: [38.05, 49.65],
                waypoints: [[38.05, 49.65]],
                speed: 600,
                heading: 248,
                altitude: 4500,
                updatedAt: now,
                detectedAt: detectedStr
            },
            {
                id: '№0104',
                type: 'aircraft',
                count: 1,
                status: 'friendly',
                lat: 48.20,
                lng: 28.40,
                origin: [27.30, 47.65],
                waypoints: [[27.30, 47.65]],
                speed: 220,
                heading: 42,
                altitude: 6200,
                updatedAt: now,
                detectedAt: detectedStr
            }
        ];

        setTargets(testTargets);
    }

    function init(map) {
        mapInstance = map;

        map.on('style.load', () => {
            iconsLoaded = false;
            ensureLayers(map);
        });

        if (map.isStyleLoaded()) {
            ensureLayers(map);
        }

        const labelsBtn = document.getElementById('labels-toggle');
        if (labelsBtn) {
            labelsBtn.addEventListener('click', () => {
                setLabelsVisibility(!labelsVisible);
            });
        }

        const testBtn = document.getElementById('btn-run-test-scenario');
        if (testBtn) {
            testBtn.addEventListener('click', loadTestScenario);
        }

        const clearBtn = document.getElementById('btn-clear-map');
        if (clearBtn) {
            clearBtn.addEventListener('click', clearTargets);
        }

        if (global.OperatorControls && typeof global.OperatorControls.init === 'function') {
            global.OperatorControls.init(map);
        }

        startAnimationLoop();
    }

    global.TargetsRenderer = {
        init,
        setTargets,
        getTargets,
        getTargetById,
        addTarget,
        removeTarget,
        updateTargetWithWaypoint,
        setSelectedTarget,
        clearTargets,
        loadTestScenario,
        setLabelsVisibility
    };
})(window);
