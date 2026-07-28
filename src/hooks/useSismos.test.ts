import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, cleanup } from '@testing-library/react'
import type { Sismo } from '../lib/igp/types'
import { useSismos } from './useSismos'
import { fetchSismos } from '../lib/igp/client'

// Se mockea el cliente del IGP: el hook no debe hacer red real ni conocer la
// forma cruda de ArcGIS, solo consumir Sismo[] ya normalizado.
vi.mock('../lib/igp/client', () => ({
  fetchSismos: vi.fn(),
}))

const fetchSismosMock = vi.mocked(fetchSismos)

function sismo(id: number, magnitud: number): Sismo {
  return {
    id,
    instante: new Date(Date.UTC(2026, 6, 18, 21, 24, 34)),
    lat: -12.12,
    lon: -75.28,
    profundidadKm: 24,
    magnitud,
    referencia: '7 km al S de Chupaca, Chupaca - Junín',
    intensidad: 'IV-V Chupaca',
  }
}

/** Promesa controlable a mano, para observar el estado intermedio de carga. */
function deferred<T>() {
  let resolve!: (valor: T) => void
  let reject!: (motivo: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  fetchSismosMock.mockReset()
})

afterEach(() => {
  // Cleanup manual: vitest corre sin `globals: true`, asi que el auto-cleanup
  // de Testing Library no se engancha y los hooks quedarian montados.
  cleanup()
  vi.restoreAllMocks()
})

describe('useSismos', () => {
  it('arranca en estado de carga, sin sismos y sin error', () => {
    fetchSismosMock.mockReturnValue(deferred<Sismo[]>().promise)

    const { result } = renderHook(() => useSismos())

    expect(result.current.cargando).toBe(true)
    expect(result.current.sismos).toEqual([])
    expect(result.current.error).toBeNull()
  })

  it('expone los sismos y apaga la carga cuando el cliente resuelve', async () => {
    const datos = [sismo(1, 5.1), sismo(2, 3.4)]
    fetchSismosMock.mockResolvedValue(datos)

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.cargando).toBe(false))
    expect(result.current.sismos).toEqual(datos)
    expect(result.current.error).toBeNull()
  })

  it('expone el mensaje de error y deja la lista vacia cuando el cliente falla', async () => {
    fetchSismosMock.mockRejectedValue(new Error('la API del IGP respondio con status 500'))

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.cargando).toBe(false))
    expect(result.current.error).toBe('la API del IGP respondio con status 500')
    expect(result.current.sismos).toEqual([])
  })

  it('convierte un rechazo que no es Error en un mensaje legible, no en "[object Object]"', async () => {
    fetchSismosMock.mockRejectedValue({ codigo: 500 })

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.error).toBe('No se pudieron cargar los sismos del IGP')
  })

  it('consulta al cliente una sola vez aunque el componente vuelva a renderizar', async () => {
    fetchSismosMock.mockResolvedValue([sismo(1, 5.1)])

    const { result, rerender } = renderHook(() => useSismos())
    await waitFor(() => expect(result.current.cargando).toBe(false))

    rerender()
    rerender()

    expect(fetchSismosMock).toHaveBeenCalledTimes(1)
  })

  it('no aplica la respuesta si el hook ya se desmonto', async () => {
    const pendiente = deferred<Sismo[]>()
    fetchSismosMock.mockReturnValue(pendiente.promise)

    const { result, unmount } = renderHook(() => useSismos())
    unmount()
    pendiente.resolve([sismo(1, 5.1)])
    await pendiente.promise

    // El resultado congelado en el desmontaje sigue en estado de carga:
    // nunca se escribio estado sobre un hook muerto.
    expect(result.current.cargando).toBe(true)
    expect(result.current.sismos).toEqual([])
  })
})
