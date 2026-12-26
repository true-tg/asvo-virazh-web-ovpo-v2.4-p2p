/**
 * ============================================================================
 * СИСТЕМА МОНІТОРИНГУ // НАВЧАЛЬНИЙ СТЕНД
 * Спільний модуль ініціалізації карти, керування темами, годинника та HUD
 * ============================================================================
 */

(function () {
    'use strict';

    const CONFIG = {
        storageKey: 'osint-training-theme',
        defaultTheme: 'light',
        center: [31.4, 48.5],
        zoom: 5.8,
        minZoom: 3.5,
        maxZoom: 18,
        styles: {
            light: 'https://tiles.openfreemap.org/styles/positron',
            dark: 'https://tiles.openfreemap.org/styles/dark'
        }
    };

    const ICONS = {
        sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>',
        moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>'
    };

    function getInitialTheme() {
        try {
            const saved = localStorage.getItem(CONFIG.storageKey);
            if (saved === 'light' || saved === 'dark') {
                return saved;
            }
        } catch (err) {
            console.warn('Не вдалося прочитати localStorage:', err);
        }
        return CONFIG.defaultTheme;
    }

    function saveTheme(theme) {
        try {
            localStorage.setItem(CONFIG.storageKey, theme);
        } catch (err) {
            console.warn('Не вдалося зберегти тему в localStorage:', err);
        }
    }

    function applyThemeToDOM(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        const iconEl = document.getElementById('theme-toggle-icon');
        const labelEl = document.getElementById('theme-toggle-label');

        if (iconEl && labelEl) {
            if (theme === 'light') {
                iconEl.innerHTML = ICONS.moon;
                labelEl.textContent = 'Темна мапа';
            } else {
                iconEl.innerHTML = ICONS.sun;
                labelEl.textContent = 'Світла мапа';
            }
        }
    }

    function formatDMS(decimal, isLat) {
        const absVal = Math.abs(decimal);
        const degrees = Math.floor(absVal);
        const minutesFull = (absVal - degrees) * 60;
        const minutes = Math.floor(minutesFull);
        const seconds = ((minutesFull - minutes) * 60).toFixed(1);
        const hemi = isLat ? (decimal >= 0 ? 'N' : 'S') : (decimal >= 0 ? 'E' : 'W');
        return `${String(degrees).padStart(isLat ? 2 : 3, '0')}°${String(minutes).padStart(2, '0')}'${String(seconds).padStart(4, '0')}" ${hemi}`;
    }

    function formatDecimal(lng, lat) {
        const latHemi = lat >= 0 ? 'N' : 'S';
        const lngHemi = lng >= 0 ? 'E' : 'W';
        return `${Math.abs(lat).toFixed(4)}° ${latHemi}, ${Math.abs(lng).toFixed(4)}° ${lngHemi}`;
    }

    function customizeMapStyle(map, theme) {
        try {
            const style = map.getStyle();
            if (!style || !Array.isArray(style.layers)) return;

            style.layers.forEach((layer) => {
                if (layer.type === 'symbol' && layer.layout && layer.layout['text-field']) {
                    if (layer.id.includes('place') || layer.id.includes('label') || layer.id.includes('city')) {
                        try {
                            map.setLayoutProperty(layer.id, 'text-field', [
                                'coalesce',
                                ['get', 'name:uk'],
                                ['get', 'name:latin'],
                                ['get', 'name']
                            ]);
                        } catch (_) {
                            // Пропускаємо шари, що не підтримують зміну text-field
                        }
                    }
                }

                if (theme === 'light') {
                    if (layer.id === 'background' && layer.type === 'background') {
                        map.setPaintProperty(layer.id, 'background-color', '#f2f3f5');
                    }
                    if (layer.id.includes('water') && layer.type === 'fill') {
                        map.setPaintProperty(layer.id, 'fill-color', '#dce4ec');
                    }
                } else {
                    if (layer.id === 'background' && layer.type === 'background') {
                        map.setPaintProperty(layer.id, 'background-color', '#0b0f14');
                    }
                }
            });
        } catch (err) {
            console.warn('Помилка кастомізації стилю:', err);
        }
    }

    function startClocks() {
        const kyivEl = document.getElementById('clock-kyiv');
        const utcEl = document.getElementById('clock-utc');

        const kyivFormatter = new Intl.DateTimeFormat('uk-UA', {
            timeZone: 'Europe/Kyiv',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });

        const utcFormatter = new Intl.DateTimeFormat('uk-UA', {
            timeZone: 'UTC',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });

        function update() {
            const now = new Date();
            if (kyivEl) kyivEl.textContent = kyivFormatter.format(now);
            if (utcEl) utcEl.textContent = utcFormatter.format(now);
        }

        update();
        setInterval(update, 1000);
    }

    function initSystem() {
        let currentTheme = getInitialTheme();
        applyThemeToDOM(currentTheme);
        startClocks();

        if (typeof maplibregl === 'undefined') {
            console.error('MapLibre GL JS не завантажено.');
            return;
        }

        const map = new maplibregl.Map({
            container: 'map',
            style: CONFIG.styles[currentTheme],
            center: CONFIG.center,
            zoom: CONFIG.zoom,
            minZoom: CONFIG.minZoom,
            maxZoom: CONFIG.maxZoom,
            attributionControl: false
        });

        map.addControl(
            new maplibregl.NavigationControl({ visualizePitch: true, showZoom: true, showCompass: true }),
            'top-right'
        );

        map.addControl(
            new maplibregl.ScaleControl({ maxWidth: 140, unit: 'metric' }),
            'bottom-left'
        );

        map.on('style.load', () => {
            customizeMapStyle(map, currentTheme);
        });

        const coordsDecEl = document.getElementById('coords-dec');
        const coordsDmsEl = document.getElementById('coords-dms');
        const zoomEl = document.getElementById('map-zoom');

        function updateZoomIndicator() {
            if (zoomEl) zoomEl.textContent = map.getZoom().toFixed(2);
        }

        map.on('load', updateZoomIndicator);
        map.on('zoom', updateZoomIndicator);

        map.on('mousemove', (e) => {
            const { lng, lat } = e.lngLat;
            if (coordsDecEl) coordsDecEl.textContent = formatDecimal(lng, lat);
            if (coordsDmsEl) coordsDmsEl.textContent = `${formatDMS(lat, true)}, ${formatDMS(lng, false)}`;
        });

        if (coordsDecEl) coordsDecEl.textContent = formatDecimal(CONFIG.center[0], CONFIG.center[1]);
        if (coordsDmsEl) coordsDmsEl.textContent = `${formatDMS(CONFIG.center[1], true)}, ${formatDMS(CONFIG.center[0], false)}`;

        const themeToggleBtn = document.getElementById('theme-toggle');
        if (themeToggleBtn) {
            themeToggleBtn.addEventListener('click', () => {
                currentTheme = currentTheme === 'light' ? 'dark' : 'light';
                saveTheme(currentTheme);
                applyThemeToDOM(currentTheme);
                map.setStyle(CONFIG.styles[currentTheme]);
            });
        }

        window.OSINT_MAP = map;

        // Підключення рендерера цілей (Етап 2)
        if (window.TargetsRenderer && typeof window.TargetsRenderer.init === 'function') {
            window.TargetsRenderer.init(map);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSystem);
    } else {
        initSystem();
    }
})();
