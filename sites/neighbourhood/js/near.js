// How far each shop is from the visitor. The visitor's position comes from their own
// browser, after it asks them. It is kept in memory only: it is never saved, put in the
// address, or sent anywhere. The assistant is given distances, not the position.
import { isPosition } from "../kit/business.js";

/** Shops within this distance count as nearby. */
export const NEARBY_KM = 25;

const EARTH_KM = 6371;
const radians = (degrees) => (degrees * Math.PI) / 180;

/**
 * The straight-line distance between two positions.
 *
 * :param a, b: {lat, lng} in degrees.
 * :return: Kilometres.
 */
export function distanceKm(a, b) {
  const h = Math.sin(radians(b.lat - a.lat) / 2) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "350 m away", "2.4 km away" or "14 km away". */
export function distanceText(km) {
  if (km < 0.975) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m away`;
  return `${km < 9.95 ? km.toFixed(1) : Math.round(km)} km away`;
}

/**
 * How far a listed shop is. Demo shops are made up, so they have no distance.
 *
 * :param shop: An index entry.
 * :param near: The visitor's position, or null.
 * :return: Kilometres, or null when either position is not known.
 */
export function distanceTo(shop, near) {
  return near && !shop.demo && isPosition(shop.business.location) ? distanceKm(near, shop.business.location) : null;
}

/**
 * Ask the browser where the visitor is. The browser asks the visitor first.
 *
 * :return: {near: {lat, lng}} or {problem: "unsupported", "denied" or "failed"}.
 */
export function askPosition(geolocation = globalThis.navigator?.geolocation, options = {}) {
  if (!geolocation) return Promise.resolve({ problem: "unsupported" });
  return new Promise((resolve) => {
    geolocation.getCurrentPosition(
      ({ coords }) => resolve({ near: { lat: coords.latitude, lng: coords.longitude }, accuracy: coords.accuracy }),
      (error) => resolve({ problem: error.code === 1 ? "denied" : "failed" }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000, ...options },
    );
  });
}
