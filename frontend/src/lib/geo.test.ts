import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  describeAccuracy,
  distanceMeters,
  getCurrentPosition,
  LocationError,
  SETTLE_MS,
} from './geo'

describe('distanceMeters', () => {
  it('is zero for the same point', () => {
    expect(distanceMeters(14.5547, 121.0244, 14.5547, 121.0244)).toBeCloseTo(0, 5)
  })

  it('measures a short distance accurately', () => {
    // Roughly 111 m north of the Manila office pin.
    const metres = distanceMeters(14.5547, 121.0244, 14.5557, 121.0244)
    expect(metres).toBeGreaterThan(105)
    expect(metres).toBeLessThan(118)
  })

  it('measures the distance between the two branches', () => {
    // Manila to Cebu is roughly 570 km.
    const metres = distanceMeters(14.5547, 121.0244, 10.3157, 123.8854)
    expect(metres).toBeGreaterThan(560_000)
    expect(metres).toBeLessThan(590_000)
  })

  it('is symmetric', () => {
    const forward = distanceMeters(14.5547, 121.0244, 14.4795, 121.0198)
    const backward = distanceMeters(14.4795, 121.0198, 14.5547, 121.0244)
    expect(forward).toBeCloseTo(backward, 6)
  })
})

describe('describeAccuracy', () => {
  it('describes a reading in words rather than metres', () => {
    expect(describeAccuracy(8)).toBe('Very good')
    expect(describeAccuracy(30)).toBe('Good')
    expect(describeAccuracy(60)).toBe('Fair')
    expect(describeAccuracy(200)).toBe('Poor')
  })
})

describe('getCurrentPosition', () => {
  type OnReading = (position: GeolocationPosition) => void
  type OnError = (error: GeolocationPositionError) => void

  let onReading: OnReading
  let onError: OnError
  const clearWatch = vi.fn()

  const reading = (latitude: number, accuracy: number) =>
    ({
      coords: { latitude, longitude: 120.47, accuracy },
      timestamp: Date.now(),
    }) as unknown as GeolocationPosition

  const failure = (code: number) =>
    ({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }) as GeolocationPositionError

  beforeEach(() => {
    vi.useFakeTimers()
    clearWatch.mockReset()
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition: (success: OnReading, error: OnError) => {
          onReading = success
          onError = error
          return 7
        },
        clearWatch,
      },
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns at once when a reading is already accurate', async () => {
    const result = getCurrentPosition()
    onReading(reading(15.81, 8))
    await expect(result).resolves.toMatchObject({ latitude: 15.81, accuracy: 8 })
    expect(clearWatch).toHaveBeenCalledWith(7)
  })

  it('keeps listening past a rough first reading and returns the best one', async () => {
    const result = getCurrentPosition()
    onReading(reading(15.80, 600)) // the rough Wi-Fi / cell answer
    await vi.advanceTimersByTimeAsync(2_000)
    onReading(reading(15.82, 45))
    onReading(reading(15.83, 90)) // a worse one later must not replace it
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    await expect(result).resolves.toMatchObject({ latitude: 15.82, accuracy: 45 })
    expect(clearWatch).toHaveBeenCalledWith(7)
  })

  it('stops early once a reading becomes accurate enough', async () => {
    const result = getCurrentPosition()
    onReading(reading(15.80, 600))
    await vi.advanceTimersByTimeAsync(1_000)
    onReading(reading(15.82, 12))
    await expect(result).resolves.toMatchObject({ accuracy: 12 })
  })

  it('fails straight away when permission is refused', async () => {
    const result = getCurrentPosition()
    onError(failure(1))
    await expect(result).rejects.toMatchObject({ code: 'DENIED' })
    expect(clearWatch).toHaveBeenCalledWith(7)
  })

  it('times out when no reading ever arrives', async () => {
    const result = getCurrentPosition(5_000)
    const settled = result.catch((error: unknown) => error)
    onError(failure(3))
    await vi.advanceTimersByTimeAsync(5_000)
    const error = await settled
    expect(error).toBeInstanceOf(LocationError)
    expect(error).toMatchObject({ code: 'TIMEOUT' })
  })
})
