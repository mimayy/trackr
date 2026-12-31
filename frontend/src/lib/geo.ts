/**
 * Getting the employee's position for a work event.
 *
 * Location is read only at the moment an event is recorded - never in the
 * background, never on a timer. That is the whole basis of the product's
 * privacy promise. Reading a position may listen to the GPS for a few seconds
 * while the event is being recorded (see getCurrentPosition), and always stops
 * before the promise returns; there is deliberately no long-lived "watch
 * position" helper here.
 */

export interface Position {
  latitude: number
  longitude: number
  accuracy: number
  capturedAt: string
}

export class LocationError extends Error {
  readonly code: 'DENIED' | 'UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED'

  constructor(code: LocationError['code'], message: string) {
    super(message)
    this.name = 'LocationError'
    this.code = code
  }
}

/** A reading this good is used straight away; there is nothing to wait for. */
export const GOOD_ENOUGH_ACCURACY_M = 20

/** How long to keep listening for a better reading after the first one. */
export const SETTLE_MS = 8_000

/**
 * Reads the current position.
 *
 * A phone's first answer is usually its rough one - from Wi-Fi or cell towers,
 * often hundreds of metres out - and the satellites sharpen it over the next
 * few seconds. Taking that first answer put employees in the wrong barangay. So
 * this listens briefly and keeps the most accurate reading: it returns as soon
 * as one is within GOOD_ENOUGH_ACCURACY_M, otherwise the best seen SETTLE_MS
 * after the first, and never later than timeoutMs. Listening stops the moment
 * it returns.
 *
 * Every failure is translated into something the employee can act on - "turn on
 * Location Services", not "PERMISSION_DENIED".
 */
export function getCurrentPosition(timeoutMs = 20_000): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(
        new LocationError(
          'UNSUPPORTED',
          "This phone's browser can't share your location. Please ask your administrator for help.",
        ),
      )
      return
    }

    let best: Position | null = null
    let lastError: GeolocationPositionError | null = null
    let settleTimer: ReturnType<typeof setTimeout> | undefined
    let watchId: number | undefined
    let finished = false

    const finish = () => {
      if (finished) return
      finished = true
      if (watchId !== undefined) navigator.geolocation.clearWatch(watchId)
      clearTimeout(deadline)
      clearTimeout(settleTimer)
      if (best) {
        resolve(best)
      } else {
        reject(toLocationError(lastError))
      }
    }

    const deadline = setTimeout(finish, timeoutMs)

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        const reading: Position = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          // Some browsers omit accuracy; treat that as "unknown but usable"
          // rather than refusing to record the event at all.
          accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : 50,
          capturedAt: new Date(position.timestamp).toISOString(),
        }
        if (!best || reading.accuracy < best.accuracy) {
          best = reading
        }
        if (best.accuracy <= GOOD_ENOUGH_ACCURACY_M) {
          finish()
        } else if (settleTimer === undefined) {
          settleTimer = setTimeout(finish, SETTLE_MS)
        }
      },
      (error) => {
        lastError = error
        // No point waiting out the clock for a permission that was refused.
        if (error.code === error.PERMISSION_DENIED) {
          best = null
          finish()
        }
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        // Never reuse a stale fix for a work event; it must be read now.
        maximumAge: 0,
      },
    )
    // A browser that answered synchronously has already finished.
    if (finished) navigator.geolocation.clearWatch(watchId)
  })
}

function toLocationError(error: GeolocationPositionError | null): LocationError {
  if (error && error.code === error.PERMISSION_DENIED) {
    return new LocationError(
      'DENIED',
      'Trackr needs permission to use your location. Please turn on Location Services for this app and try again.',
    )
  }
  if (error && error.code === error.POSITION_UNAVAILABLE) {
    return new LocationError(
      'UNAVAILABLE',
      "We can't find your location right now. Please move to an open area and try again.",
    )
  }
  return new LocationError(
    'TIMEOUT',
    'Finding your location is taking too long. Please move to an open area and try again.',
  )
}

/** Great-circle distance in metres, used for the "how far away" hints. */
export function distanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const earthRadius = 6_371_008.8
  const toRad = (value: number) => (value * Math.PI) / 180

  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2

  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function describeAccuracy(accuracy: number): string {
  if (accuracy <= 15) return 'Very good'
  if (accuracy <= 35) return 'Good'
  if (accuracy <= 75) return 'Fair'
  return 'Poor'
}
