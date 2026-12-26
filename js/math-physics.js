/**
 * ============================================================================
 * СИСТЕМА МОНІТОРИНГУ // НАВЧАЛЬНИЙ СТЕНД
 * Етап 2: Модуль фізики польоту та сферичної геометрії (math-physics.js)
 * ============================================================================
 */

(function (global) {
    'use strict';

    const EARTH_RADIUS_KM = 6371.0;

    /**
     * Переводить градуси в радіани
     */
    function toRad(deg) {
        return (deg * Math.PI) / 180;
    }

    /**
     * Переводить радіани в градуси
     */
    function toDeg(rad) {
        return (rad * 180) / Math.PI;
    }

    /**
     * Нормалізує кут у діапазон [0, 360)
     */
    function normalizeHeading(deg) {
        return ((deg % 360) + 360) % 360;
    }

    /**
     * Пряма геодезична задача на сфері Землі (R = 6371 км).
     * Обчислює кінцеві координати [lng, lat] за початковою точкою,
     * азимутом (headingDeg) та відстанню (distanceKm).
     */
    function destinationPoint(lat, lng, headingDeg, distanceKm) {
        if (!distanceKm || distanceKm <= 0) {
            return [lng, lat];
        }

        const angularDistance = distanceKm / EARTH_RADIUS_KM;
        const bearing = toRad(normalizeHeading(headingDeg));

        const lat1 = toRad(lat);
        const lng1 = toRad(lng);

        const sinLat1 = Math.sin(lat1);
        const cosLat1 = Math.cos(lat1);
        const sinAd = Math.sin(angularDistance);
        const cosAd = Math.cos(angularDistance);

        const sinLat2 = sinLat1 * cosAd + cosLat1 * sinAd * Math.cos(bearing);
        const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));

        const y = Math.sin(bearing) * sinAd * cosLat1;
        const x = cosAd - sinLat1 * Math.sin(lat2);
        const lng2 = lng1 + Math.atan2(y, x);

        return [
            ((toDeg(lng2) + 540) % 360) - 180,
            toDeg(lat2)
        ];
    }

    /**
     * Обчислює точні поточні координати цілі [lng, lat] на момент currentTime.
     *
     * @param {Object} target - об'єкт цілі ({ lat, lng, speed, heading, updatedAt })
     * @param {number} [currentTime=Date.now()] - timestamp у мілісекундах
     * @returns {[number, number]} координати у форматі GeoJSON [lng, lat]
     */
    function calculateCurrentPosition(target, currentTime) {
        const now = typeof currentTime === 'number' ? currentTime : Date.now();
        const baseTime = typeof target.updatedAt === 'number' ? target.updatedAt : now;
        const elapsedHours = Math.max(0, (now - baseTime) / 3600000);
        const speedKmh = Math.max(0, Number(target.speed) || 0);
        const distanceKm = speedKmh * elapsedHours;

        return destinationPoint(target.lat, target.lng, target.heading, distanceKm);
    }

    /**
     * Обчислює лінію прогнозованого курсу на minutesAhead хвилин вперед.
     *
     * @param {Object} target - об'єкт цілі
     * @param {number} [minutesAhead=5] - горизонт екстраполяції у хвилинах
     * @param {number} [currentTime=Date.now()] - timestamp у мілісекундах
     * @returns {Array<[number, number]>} масив із двох точок [[lng1, lat1], [lng2, lat2]]
     */
    function calculateExtrapolationLine(target, minutesAhead, currentTime) {
        const minutes = typeof minutesAhead === 'number' ? minutesAhead : 5;
        const startPos = calculateCurrentPosition(target, currentTime);
        const speedKmh = Math.max(0, Number(target.speed) || 0);
        const distanceKm = speedKmh * (minutes / 60);
        const endPos = destinationPoint(startPos[1], startPos[0], target.heading, distanceKm);

        return [startPos, endPos];
    }

    /**
     * Формула гаверсинусів: відстань між двома точками на сфері у кілометрах
     */
    function haversineDistanceKm(lat1, lng1, lat2, lng2) {
        const dLat = toRad(lat2 - lat1);
        const dLng = toRad(lng2 - lng1);
        const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
            Math.sin(dLng / 2) * Math.sin(dLng / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return EARTH_RADIUS_KM * c;
    }

    // Публічний інтерфейс модуля
    global.MathPhysics = {
        EARTH_RADIUS_KM,
        toRad,
        toDeg,
        normalizeHeading,
        destinationPoint,
        calculateCurrentPosition,
        calculateExtrapolationLine,
        haversineDistanceKm
    };
})(window);
