/**
 * ============================================================================
 * СИСТЕМА МОНІТОРИНГУ // НАВЧАЛЬНИЙ СТЕНД
 * Спільний модуль ініціалізації карти, керування темами, годинника та HUD
 * ============================================================================
 */

(function () {
    'use strict';

    // Конфігурація стилів OpenFreeMap та початкового положення карти
    const CONFIG = {
        storageKey: 'osint-training-theme',
        defaultTheme: 'light',
        center: [31.4, 48.5], // Україна [lng, lat]
        zoom: 5.8,
        minZoom: 3.5,
        maxZoom: 18,
        styles: {
            light: 'https://tiles.openfreemap.org/styles/positron',
            dark: 'https://tiles.openfreemap.org/styles/dark'
        }
    };

    // SVG-іконки для кнопки перемикання теми
    const ICONS = {
        sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>',
        moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>'
    };

    /**
     * Отримує збережену тему з localStorage або повертає світлу за замовчуванням
     */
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

    /**
     * Зберігає обрану тему в localStorage
     */
    function saveTheme(theme) {
        try {
            localStorage.setItem(CONFIG.storageKey, theme);
        } catch (err) {
            console.warn('Не вдалося зберегти тему в localStorage:', err);
        }
    }

    /**
     * Оновлює атрибут data-theme та вигляд кнопки перемикання теми
     */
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

    /**
     * Переводить десяткові градуси у формат DMS (градуси-мінути-секунди)
     */
    function formatDMS(decimal, isLat) {
        const absVal = Math.abs(decimal);
        const degrees = Math.floor(absVal);
        const minutesFull = (absVal - degrees) * 60;
        const minutes = Math.floor(minutesFull);
        const seconds = ((minutesFull - minutes) * 60).toFixed(1);

        const hemi = isLat
            ? (decimal >= 0 ? 'N' : 'S')
            : (decimal >= 0 ? 'E' : 'W');

        const degPad = String(degrees).padStart(isLat ? 2 : 3, '0');
        const minPad = String(minutes).padStart(2, '0');
        const secPad = String(seconds).padStart(4, '0');

        return `${degPad}°${minPad}'${secPad}" ${hemi}`;
    }

    /**
     * Форматує координати у десятковий рядок
     */
    function formatDecimal(lng, lat) {
        const latHemi = lat >= 0 ? 'N' : 'S';
        const lngHemi = lng >= 0 ? 'E' : 'W';
        return `${Math.abs(lat).toFixed(4)}° ${latHemi}, ${Math.abs(lng).toFixed(4)}° ${lngHemi}`;
    }

    /**
     * Застосовує легку кастомізацію стилю після завантаження тайлів:
     * пріоритет українських назв населених пунктів та чітка контрастність
     */
    function customizeMapStyle(map, theme) {
        try {
            const style = map.getStyle();
            if (!style || !Array.isArray(style.layers)) return;

            style.layers.forEach((layer) => {
                // Українська локалізація підписів, де це підтримується векторними тайлами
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
                            // Деякі шари можуть не дозволяти перевизначення text-field
                        }
                    }
                }

                // Акуратне приглушення/контраст підкладки для світлої та темної теми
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
            console.warn('Помилка під час кастомізації стилю карти:', err);
        }
    }

    /**
     * Запускає астрономічний годинник (Київський час EET/EEST та UTC)
     */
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

    /**
     * Ініціалізує карту MapLibre GL JS та підключає всі інтерактивні елементи HUD
     */
    function initSystem() {
        let currentTheme = getInitialTheme();
        applyThemeToDOM(currentTheme);

        // Запуск годинників
        startClocks();

        // Перевірка наявності MapLibre GL JS
        if (typeof maplibregl === 'undefined') {
            console.error('MapLibre GL JS не завантажено.');
            return;
        }

        // Створення екземпляра карти
        const map = new maplibregl.Map({
            container: 'map',
            style: CONFIG.styles[currentTheme],
            center: CONFIG.center,
            zoom: CONFIG.zoom,
            minZoom: CONFIG.minZoom,
            maxZoom: CONFIG.maxZoom,
            attributionControl: false // Використовуємо власний охайний блок у HUD
        });

        // Додавання контролів навігації (зум +/- та компас)
        map.addControl(
            new maplibregl.NavigationControl({
                visualizePitch: true,
                showZoom: true,
                showCompass: true
            }),
            'top-right'
        );

        // Додавання масштабної лінійки у кілометрах
        map.addControl(
            new maplibregl.ScaleControl({
                maxWidth: 140,
                unit: 'metric'
            }),
            'bottom-left'
        );

        // Кастомізація стилю після кожного завантаження стилю
        map.on('style.load', () => {
            customizeMapStyle(map, currentTheme);
        });

        // Оновлення індикаторів координат та масштабу
        const coordsDecEl = document.getElementById('coords-dec');
        const coordsDmsEl = document.getElementById('coords-dms');
        const zoomEl = document.getElementById('map-zoom');

        function updateZoomIndicator() {
            if (zoomEl) {
                zoomEl.textContent = map.getZoom().toFixed(2);
            }
        }

        map.on('load', updateZoomIndicator);
        map.on('zoom', updateZoomIndicator);

        map.on('mousemove', (e) => {
            const { lng, lat } = e.lngLat;
            if (coordsDecEl) {
                coordsDecEl.textContent = formatDecimal(lng, lat);
            }
            if (coordsDmsEl) {
                coordsDmsEl.textContent = `${formatDMS(lat, true)}, ${formatDMS(lng, false)}`;
            }
        });

        // Початкове відображення координат центру
        if (coordsDecEl) {
            coordsDecEl.textContent = formatDecimal(CONFIG.center[0], CONFIG.center[1]);
        }
        if (coordsDmsEl) {
            coordsDmsEl.textContent = `${formatDMS(CONFIG.center[1], true)}, ${formatDMS(CONFIG.center[0], false)}`;
        }

        // Обробник кнопки перемикання теми
        const themeToggleBtn = document.getElementById('theme-toggle');
        if (themeToggleBtn) {
            themeToggleBtn.addEventListener('click', () => {
                currentTheme = currentTheme === 'light' ? 'dark' : 'light';
                saveTheme(currentTheme);
                applyThemeToDOM(currentTheme);
                map.setStyle(CONFIG.styles[currentTheme]);
            });
        }

        // Експорт об'єкта карти у глобальний простір для майбутніх етапів
        window.OSINT_MAP = map;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSystem);
    } else {
        initSystem();
    }
})();
