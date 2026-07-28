import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { StrictMode } from 'react'
import { renderHook, waitFor, cleanup, act } from '@testing-library/react'
import type { Sismo } from '../lib/igp/types'
import { MENSAJES_ERROR_IGP, clasificarErrorIgp, useSismos } from './useSismos'
import { ErrorIgp, fetchResultadoSismos } from '../lib/igp/client'
import type { ResultadoSismos } from '../lib/igp/client'

// Se mockea SOLO la funcion de red: el hook no debe hacer red real ni conocer
// la forma cruda de ArcGIS. `ErrorIgp` y `esErrorIgp` se dejan REALES a
// proposito, porque la clasificacion del hook depende de ellos: mockearlos
// probaria un contrato inventado en vez del que expone el cliente.
vi.mock('../lib/igp/client', async (importarReal) => {
  const real = await importarReal<typeof import('../lib/igp/client')>()
  return { ...real, fetchResultadoSismos: vi.fn() }
})

const fetchResultadoMock = vi.mocked(fetchResultadoSismos)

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

/** Respuesta del cliente, completa salvo que se pida truncada. */
function resultado(sismos: Sismo[], truncado = false): ResultadoSismos {
  return { sismos, truncado }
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

/** Opciones con las que el hook llamo al cliente en la enesima consulta. */
function opcionesDeConsulta(indice = 0) {
  const llamada = fetchResultadoMock.mock.calls[indice]
  if (!llamada) throw new Error(`el hook no hizo la consulta numero ${indice}`)
  return llamada[0]
}

beforeEach(() => {
  fetchResultadoMock.mockReset()
})

afterEach(() => {
  // Redundante con el auto-cleanup que engancha `globals: true` en
  // vite.config.ts, y a proposito: llamarlo dos veces es inocuo, pero deja el
  // archivo sano si alguien apaga esa opcion.
  cleanup()
  vi.restoreAllMocks()
})

describe('useSismos', () => {
  it('arranca en estado de carga, sin sismos y sin error', () => {
    fetchResultadoMock.mockReturnValue(deferred<ResultadoSismos>().promise)

    const { result } = renderHook(() => useSismos())

    expect(result.current.cargando).toBe(true)
    expect(result.current.sismos).toEqual([])
    expect(result.current.error).toBeNull()
    expect(result.current.truncado).toBe(false)
  })

  it('expone los sismos y apaga la carga cuando el cliente resuelve', async () => {
    const datos = [sismo(1, 5.1), sismo(2, 3.4)]
    fetchResultadoMock.mockResolvedValue(resultado(datos))

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.cargando).toBe(false))
    expect(result.current.sismos).toEqual(datos)
    expect(result.current.error).toBeNull()
  })

  it('expone un mensaje de error y deja la lista vacia cuando el cliente falla', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchResultadoMock.mockRejectedValue(
      new ErrorIgp('servicio-no-disponible', 'fetchSismos: status 500', { status: 500 }),
    )

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.cargando).toBe(false))
    expect(result.current.error).toBe(MENSAJES_ERROR_IGP['servicio-no-disponible'])
    expect(result.current.sismos).toEqual([])
  })

  it('convierte un rechazo que no es ErrorIgp en un mensaje legible, no en "[object Object]"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchResultadoMock.mockRejectedValue({ codigo: 500 })

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.error).toBe(MENSAJES_ERROR_IGP.desconocido)
  })

  it('consulta al cliente una sola vez aunque el componente vuelva a renderizar', async () => {
    fetchResultadoMock.mockResolvedValue(resultado([sismo(1, 5.1)]))

    const { result, rerender } = renderHook(() => useSismos())
    await waitFor(() => expect(result.current.cargando).toBe(false))

    rerender()
    rerender()

    expect(fetchResultadoMock).toHaveBeenCalledTimes(1)
  })
})

// ---------------------------------------------------------------------------
// Datos incompletos
//
// ArcGIS pagina EN SILENCIO: si hay mas registros que su limite devuelve
// `exceededTransferLimit` y una lista recortada, con HTTP 200 y sin nada mas
// que distinga esa respuesta de una completa. Mostrar esos sismos como si
// fueran todos, en un mapa de desastre, es peor que no mostrarlos.
// ---------------------------------------------------------------------------
describe('useSismos: datos incompletos', () => {
  it('propaga la señal de truncamiento del cliente', async () => {
    fetchResultadoMock.mockResolvedValue(resultado([sismo(1, 5.1)], true))

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.cargando).toBe(false))
    expect(result.current.truncado).toBe(true)
    // Los sismos que SI llegaron se muestran igual: incompleto no es inservible.
    expect(result.current.sismos).toHaveLength(1)
  })

  it('no marca truncamiento cuando la respuesta vino completa', async () => {
    fetchResultadoMock.mockResolvedValue(resultado([sismo(1, 5.1)], false))

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.cargando).toBe(false))
    expect(result.current.truncado).toBe(false)
  })

  it('no arrastra un truncamiento a un estado de error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchResultadoMock.mockRejectedValue(new ErrorIgp('sin-conexion', 'sin red'))

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.truncado).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Cancelacion real (A5)
//
// La guarda `vigente` sola nunca cancelaba nada: dejaba la peticion viva y
// tiraba su resultado. Con AbortController la peticion se corta de verdad.
//
// PERO la guarda NO sobra, y esto esta verificado leyendo el cliente
// (src/lib/igp/client.ts:294-308): el codigo 'cancelado' se produce DENTRO del
// catch, o sea solo si `fetch` o `response.json()` alcanzaron a lanzar. Si la
// respuesta ya llego y se parseo, abortar despues NO rechaza la promesa y el
// `.then` viejo corre igual. Esa carrera la cierra `vigente`, no el abort.
// ---------------------------------------------------------------------------
describe('useSismos: cancelacion de la peticion', () => {
  it('le pasa un signal al cliente para poder cancelar', () => {
    fetchResultadoMock.mockReturnValue(deferred<ResultadoSismos>().promise)

    renderHook(() => useSismos())

    expect(opcionesDeConsulta()?.signal).toBeInstanceOf(AbortSignal)
    expect(opcionesDeConsulta()?.signal?.aborted).toBe(false)
  })

  it('aborta la peticion al desmontar, en vez de dejarla viva ignorando su resultado', () => {
    fetchResultadoMock.mockReturnValue(deferred<ResultadoSismos>().promise)

    const { unmount } = renderHook(() => useSismos())
    const signal = opcionesDeConsulta()?.signal

    unmount()

    expect(signal?.aborted).toBe(true)
  })

  it('aborta tambien la peticion del efecto que StrictMode descarta', () => {
    fetchResultadoMock.mockReturnValue(deferred<ResultadoSismos>().promise)

    renderHook(() => useSismos(), { wrapper: StrictMode })

    expect(opcionesDeConsulta(0)?.signal?.aborted).toBe(true)
    expect(opcionesDeConsulta(1)?.signal?.aborted).toBe(false)
  })

  it('no pinta NINGUN error cuando la cancelacion es nuestra: desmontar no es fallar', async () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    const pendiente = deferred<ResultadoSismos>()
    fetchResultadoMock.mockReturnValue(pendiente.promise)

    const { result } = renderHook(() => useSismos())

    await act(async () => {
      pendiente.reject(
        new ErrorIgp('cancelado', 'fetchSismos: consulta cancelada por el consumidor'),
      )
      await pendiente.promise.catch(() => undefined)
    })

    expect(result.current.error).toBeNull()
    // Tampoco ensucia la consola: no hay nada que depurar en un desmontaje.
    expect(consola).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// Guarda del efecto cancelado (`let vigente = true`)
//
// POR QUE NO ALCANZA MIRAR EL DESMONTAJE: en React 18+ un setState sobre un
// componente ya desmontado es un no-op silencioso. "Monto, desmonto, resuelvo y
// miro result.current" da el mismo resultado congelado CON guarda y SIN ella.
//
// Lo que si es observable es el efecto CANCELADO de un componente VIVO, que es
// lo que produce StrictMode en cada montaje (efecto -> cleanup -> efecto). Ahi
// el setState del efecto viejo SI escribe, y sin guarda una respuesta vieja
// pisa a la nueva.
// ---------------------------------------------------------------------------
describe('useSismos: guarda del efecto cancelado', () => {
  it('monta el efecto dos veces bajo StrictMode, como en desarrollo', () => {
    fetchResultadoMock.mockReturnValue(deferred<ResultadoSismos>().promise)

    renderHook(() => useSismos(), { wrapper: StrictMode })

    // Si esto fuera 1, los dos tests de abajo no estarian probando nada.
    expect(fetchResultadoMock).toHaveBeenCalledTimes(2)
  })

  it('descarta la respuesta del efecto cancelado y conserva la del vigente', async () => {
    const cancelado = deferred<ResultadoSismos>()
    const vigente = deferred<ResultadoSismos>()
    fetchResultadoMock.mockReturnValueOnce(cancelado.promise).mockReturnValueOnce(vigente.promise)

    const { result } = renderHook(() => useSismos(), { wrapper: StrictMode })

    // El efecto vigente resuelve primero; el cancelado llega tarde con datos
    // viejos y, sin guarda, pisaria el estado bueno. Abortar no lo impide: la
    // promesa ya estaba resuelta cuando llego el abort.
    await act(async () => {
      vigente.resolve(resultado([sismo(2, 3.4)]))
      await vigente.promise
    })
    await act(async () => {
      cancelado.resolve(resultado([sismo(1, 5.1)]))
      await cancelado.promise
    })

    expect(result.current.sismos).toEqual([sismo(2, 3.4)])
    expect(result.current.error).toBeNull()
  })

  it('descarta el ERROR del efecto cancelado y no borra los sismos ya cargados', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const cancelado = deferred<ResultadoSismos>()
    const vigente = deferred<ResultadoSismos>()
    fetchResultadoMock.mockReturnValueOnce(cancelado.promise).mockReturnValueOnce(vigente.promise)

    const { result } = renderHook(() => useSismos(), { wrapper: StrictMode })

    await act(async () => {
      vigente.resolve(resultado([sismo(2, 3.4)]))
      await vigente.promise
    })
    await act(async () => {
      cancelado.reject(new ErrorIgp('sin-conexion', 'fallo tarde, ya descartado'))
      await cancelado.promise.catch(() => undefined)
    })

    // Sin la guarda del `.catch`, un fallo tardio de la peticion abandonada
    // vaciaria la lista y pintaria un error falso sobre datos que SI llegaron.
    expect(result.current.sismos).toEqual([sismo(2, 3.4)])
    expect(result.current.error).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Traduccion de errores
//
// Se clasifica por el `codigo` tipado del ErrorIgp, NUNCA por regex sobre el
// mensaje: acoplarse a la redaccion de otro modulo hace que baste corregir una
// tilde alla para que aca deje de coincidir, en silencio y sin test que lo note.
// ---------------------------------------------------------------------------
describe('clasificarErrorIgp', () => {
  it('devuelve el codigo del ErrorIgp tal cual, sin mirar el texto', () => {
    // Mensajes deliberadamente absurdos: si algo dependiera del texto, fallaria.
    expect(clasificarErrorIgp(new ErrorIgp('sin-conexion', 'xxx'))).toBe('sin-conexion')
    expect(clasificarErrorIgp(new ErrorIgp('tiempo-agotado', 'xxx'))).toBe('tiempo-agotado')
    expect(clasificarErrorIgp(new ErrorIgp('servicio-no-disponible', 'xxx'))).toBe(
      'servicio-no-disponible',
    )
    expect(clasificarErrorIgp(new ErrorIgp('error-api', 'xxx'))).toBe('error-api')
    expect(clasificarErrorIgp(new ErrorIgp('respuesta-invalida', 'xxx'))).toBe(
      'respuesta-invalida',
    )
  })

  it('devuelve null para una cancelacion: no hay nada que mostrarle a nadie', () => {
    expect(clasificarErrorIgp(new ErrorIgp('cancelado', 'xxx'))).toBeNull()
  })

  it('cae en "desconocido" ante cualquier cosa que no sea un ErrorIgp', () => {
    expect(clasificarErrorIgp(new TypeError('Failed to fetch'))).toBe('desconocido')
    expect(clasificarErrorIgp({ codigo: 'sin-conexion' })).toBe('desconocido')
    expect(clasificarErrorIgp(null)).toBe('desconocido')
    expect(clasificarErrorIgp(undefined)).toBe('desconocido')
  })
})

describe('MENSAJES_ERROR_IGP', () => {
  it('son frases en español, sin jerga tecnica ni ingles', () => {
    for (const mensaje of Object.values(MENSAJES_ERROR_IGP)) {
      expect(mensaje).not.toMatch(/fetch|network|error|status|http|timeout|abort|undefined|null/i)
      // Frase completa: empieza en mayuscula y termina en punto.
      expect(mensaje).toMatch(/^[A-ZÁÉÍÓÚÑ].*\.$/s)
    }
  })

  it('dice a la persona que puede hacer, no solo que fallo', () => {
    expect(MENSAJES_ERROR_IGP['sin-conexion']).toMatch(/conexión/i)
    expect(MENSAJES_ERROR_IGP['tiempo-agotado']).toMatch(/tardando|intentarlo/i)
    expect(MENSAJES_ERROR_IGP['servicio-no-disponible']).toMatch(/intentarlo|minutos/i)
    expect(MENSAJES_ERROR_IGP.desconocido).toMatch(/intentarlo|minutos/i)
  })

  it('cubre TODOS los codigos que el cliente puede lanzar, menos la cancelacion', () => {
    // El tipo ya obliga a cubrirlos (el Record no compila si falta uno). Lo que
    // el tipo no puede afirmar solo es que 'cancelado' NO tenga mensaje, porque
    // una cancelacion no se muestra.
    expect(MENSAJES_ERROR_IGP).not.toHaveProperty('cancelado')
    expect(Object.keys(MENSAJES_ERROR_IGP).sort()).toEqual([
      'desconocido',
      'error-api',
      'respuesta-invalida',
      'servicio-no-disponible',
      'sin-conexion',
      'tiempo-agotado',
    ])
  })

  it('no repite el mismo texto para causas distintas', () => {
    const textos = Object.values(MENSAJES_ERROR_IGP)
    expect(new Set(textos).size).toBe(textos.length)
  })
})

describe('useSismos: lo que llega a pantalla', () => {
  it('con la red caida no filtra jerga tecnica', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchResultadoMock.mockRejectedValue(
      new ErrorIgp('sin-conexion', 'fetchSismos: no se pudo contactar: Failed to fetch'),
    )

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.error).toBe(MENSAJES_ERROR_IGP['sin-conexion'])
    expect(result.current.error).not.toContain('Failed to fetch')
  })

  it('con la peticion vencida avisa que el servicio tarda', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchResultadoMock.mockRejectedValue(
      new ErrorIgp('tiempo-agotado', 'fetchSismos: no respondio en 10000 ms (timeout)'),
    )

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.error).toBe(MENSAJES_ERROR_IGP['tiempo-agotado'])
  })

  it('deja el detalle tecnico en consola, no en pantalla', async () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    const motivo = new ErrorIgp('respuesta-invalida', 'fetchSismos: no es JSON valido')
    fetchResultadoMock.mockRejectedValue(motivo)

    const { result } = renderHook(() => useSismos())

    await waitFor(() => expect(result.current.error).not.toBeNull())
    // El motivo crudo se conserva entero, con el objeto original (stack y
    // `cause` incluidos), no como texto aplanado.
    expect(consola).toHaveBeenCalledWith(expect.stringContaining('IGP'), motivo)
  })
})
