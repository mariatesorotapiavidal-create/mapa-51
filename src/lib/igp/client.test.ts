import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  fetchSismos,
  fetchResultadoSismos,
  ErrorIgp,
  esErrorIgp,
  WHERE_CLAUSE,
  type CodigoErrorIgp,
} from './client'

/** Captura el motivo de rechazo sin perder su tipo real. */
async function motivoDe(promesa: Promise<unknown>): Promise<unknown> {
  return promesa.then(
    () => {
      throw new Error('se esperaba un rechazo y la promesa resolvio')
    },
    (motivo: unknown) => motivo,
  )
}

// Respuesta ArcGIS minima con un feature valido.
function makeArcGisResponse(attributesList: Record<string, unknown>[]) {
  return {
    features: attributesList.map((attributes) => ({ attributes })),
  }
}

function stubFetchOnce(response: {
  ok: boolean
  status?: number
  json: () => Promise<unknown>
}): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockResolvedValue(response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/**
 * Simula el peor caso real del IGP: el servidor acepta la conexion y nunca
 * responde. El mock respeta el AbortSignal igual que el fetch real (rechaza
 * con AbortError), que es lo unico que puede desbloquear la promesa.
 */
function stubFetchQueNuncaResponde(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn((_url: string, init?: { signal?: AbortSignal }) => {
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation was aborted.', 'AbortError'))
      })
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

// Un feature valido reutilizable, con el epoch REAL del IGP (medianoche
// peruana = 05:00:00Z). Verificado en vivo el 2026-07-27.
const FEATURE_VALIDO = {
  objectid: 1,
  fecha: Date.UTC(2026, 6, 18, 5, 0, 0),
  hora: '21:24:34',
  lat: -12.12,
  lon: -75.28,
  prof: 24,
  magnitud: 5.1,
  ref: '7 km al S de Chupaca, Chupaca - Junín',
  int_: 'IV-V Chupaca',
  departamento: 'JUNÍN',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchSismos', () => {
  it('construye la URL con where=ref LIKE %Chupaca%, sin usar el campo departamento', async () => {
    const fetchMock = stubFetchOnce({ ok: true, json: async () => makeArcGisResponse([]) })

    await fetchSismos()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const calledUrl = String(fetchMock.mock.calls[0][0])
    const url = new URL(calledUrl)

    expect(url.origin + url.pathname).toBe(
      'https://ide.igp.gob.pe/arcgis/rest/services/monitoreocensis/SismosReportados/MapServer/0/query',
    )
    expect(url.searchParams.get('where')).toBe("UPPER(ref) LIKE '%CHUPACA%'")
    expect(url.searchParams.get('where')).not.toContain('departamento')
    expect(url.searchParams.get('returnGeometry')).toBe('false')
    expect(url.searchParams.get('f')).toBe('json')
  })

  it('fija el WHERE exacto: UPPER() sobre el campo y patron en MAYUSCULAS', () => {
    // Este test existe para que cambiar el filtro duela en rojo y no en
    // produccion. El modo de fallo que evita es el peor que hay: un WHERE que
    // no coincide devuelve CERO filas con HTTP 200 y sin error, o sea la app
    // se queda vacia en silencio y nadie se entera.
    // Medido en vivo el 2026-07-27:
    //   ref LIKE '%Chupaca%'        -> 12    UPPER(ref) LIKE '%CHUPACA%' -> 12
    //   UPPER(ref) LIKE '%chupaca%' -> 0     (UPPER normaliza el DATO, no el patron)
    expect(WHERE_CLAUSE).toBe("UPPER(ref) LIKE '%CHUPACA%'")
    expect(WHERE_CLAUSE).toMatch(/^UPPER\(/)
    // El patron no puede traer minusculas: con UPPER() del lado del dato, un
    // patron en minusculas nunca coincide con nada.
    const patron = WHERE_CLAUSE.match(/'%(.+)%'/)?.[1] ?? ''
    expect(patron).toBe(patron.toUpperCase())
  })

  it('parsea una respuesta valida y devuelve Sismo[] normalizado', async () => {
    stubFetchOnce({
      ok: true,
      json: async () => makeArcGisResponse([FEATURE_VALIDO]),
    })

    const sismos = await fetchSismos()

    expect(sismos).toHaveLength(1)
    expect(sismos[0]).toMatchObject({
      id: 1,
      lat: -12.12,
      lon: -75.28,
      profundidadKm: 24,
      magnitud: 5.1,
      referencia: '7 km al S de Chupaca, Chupaca - Junín',
      intensidad: 'IV-V Chupaca',
    })
  })

  it('descarta registros sucios (fecha, lat o lon en null) de la respuesta', async () => {
    stubFetchOnce({
      ok: true,
      json: async () =>
        makeArcGisResponse([
          FEATURE_VALIDO,
          {
            objectid: 2,
            fecha: null,
            hora: null,
            lat: null,
            lon: null,
            prof: null,
            magnitud: 3.2,
            ref: null,
            int_: null,
            departamento: null,
          },
        ]),
    })

    const sismos = await fetchSismos()

    expect(sismos).toHaveLength(1)
    expect(sismos[0].id).toBe(1)
  })

  it('lanza un error cuando la respuesta HTTP no es ok', async () => {
    stubFetchOnce({ ok: false, status: 500, json: async () => ({}) })

    await expect(fetchSismos()).rejects.toThrow(/500/)
  })
})

// --- Defecto 1: ArcGIS responde HTTP 200 con cuerpo de error ---

describe('fetchSismos: respuestas HTTP 200 con cuerpo invalido', () => {
  it('lanza el mensaje de ArcGIS cuando el cuerpo trae "error" pese al HTTP 200', async () => {
    // ArcGIS REST reporta fallos de negocio (where invalido, capa renombrada,
    // servicio reiniciado) con HTTP 200 y un cuerpo {"error": {...}}.
    stubFetchOnce({
      ok: true,
      json: async () => ({
        error: {
          code: 400,
          message: "Unable to complete operation. Invalid field: departamento",
          details: ['Invalid field: departamento'],
        },
      }),
    })

    await expect(fetchSismos()).rejects.toThrow(/Unable to complete operation/)
  })

  it('no filtra el TypeError de "features" undefined al usuario', async () => {
    // Regresion del sintoma reportado: el usuario leia literalmente
    // "Cannot read properties of undefined (reading 'map')".
    stubFetchOnce({
      ok: true,
      json: async () => ({ error: { code: 400, message: 'Invalid where clause' } }),
    })

    const motivo = await fetchSismos().catch((error: unknown) => error)

    expect(motivo).toBeInstanceOf(Error)
    expect((motivo as Error).message).not.toMatch(/Cannot read properties of undefined/)
    expect((motivo as Error).message).toContain('Invalid where clause')
  })

  it('lanza un error claro cuando el cuerpo no trae "features"', async () => {
    stubFetchOnce({ ok: true, json: async () => ({ objectIdFieldName: 'objectid' }) })

    await expect(fetchSismos()).rejects.toThrow(/features/)
  })

  it('lanza un error claro cuando "features" no es un array', async () => {
    stubFetchOnce({ ok: true, json: async () => ({ features: 'nope' }) })

    await expect(fetchSismos()).rejects.toThrow(/features/)
  })

  it('lanza un error claro cuando el cuerpo no es un objeto', async () => {
    stubFetchOnce({ ok: true, json: async () => null })

    await expect(fetchSismos()).rejects.toThrow(/respuesta/i)
  })

  it('ignora features cuyo "attributes" no es un objeto en vez de reventar', async () => {
    stubFetchOnce({
      ok: true,
      json: async () => ({
        features: [{ attributes: FEATURE_VALIDO }, { attributes: null }, 'basura'],
      }),
    })

    const sismos = await fetchSismos()

    expect(sismos).toHaveLength(1)
    expect(sismos[0].id).toBe(1)
  })
})

// --- Defecto 2: timeout y cancelacion ---

describe('fetchSismos: timeout y cancelacion', () => {
  it('pasa un AbortSignal al fetch', async () => {
    const fetchMock = stubFetchOnce({ ok: true, json: async () => makeArcGisResponse([]) })

    await fetchSismos()

    const init = fetchMock.mock.calls[0][1]
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('rechaza con un mensaje de timeout distinguible si el IGP nunca responde', async () => {
    stubFetchQueNuncaResponde()

    await expect(fetchSismos({ timeoutMs: 10 })).rejects.toThrow(/timeout/i)
  })

  it('el mensaje de timeout menciona los milisegundos esperados', async () => {
    stubFetchQueNuncaResponde()

    await expect(fetchSismos({ timeoutMs: 10 })).rejects.toThrow(/10 ms/)
  })

  it('aborta el fetch cuando se cancela con un signal externo', async () => {
    stubFetchQueNuncaResponde()
    const externo = new AbortController()

    const promesa = fetchSismos({ signal: externo.signal, timeoutMs: 60_000 })
    externo.abort()

    // Se distingue de un timeout: fue cancelacion pedida por el consumidor.
    await expect(promesa).rejects.toThrow(/cancel/i)
  })

  it('rechaza de inmediato si el signal externo ya venia abortado', async () => {
    const fetchMock = stubFetchQueNuncaResponde()
    const externo = new AbortController()
    externo.abort()

    await expect(fetchSismos({ signal: externo.signal })).rejects.toThrow(/cancel/i)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('no deja timers colgados tras una respuesta exitosa', async () => {
    vi.useFakeTimers()
    try {
      stubFetchOnce({ ok: true, json: async () => makeArcGisResponse([]) })

      await fetchSismos()

      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

// --- Defecto 5: resultRecordCount y exceededTransferLimit ---

describe('fetchResultadoSismos: paginacion de ArcGIS', () => {
  it('pide resultRecordCount explicito en la URL', async () => {
    const fetchMock = stubFetchOnce({ ok: true, json: async () => makeArcGisResponse([]) })

    await fetchResultadoSismos()

    const url = new URL(String(fetchMock.mock.calls[0][0]))
    const pedidos = Number(url.searchParams.get('resultRecordCount'))
    expect(Number.isInteger(pedidos)).toBe(true)
    expect(pedidos).toBeGreaterThan(0)
  })

  it('expone truncado=true cuando ArcGIS devuelve exceededTransferLimit', async () => {
    // Verificado en vivo: la capa responde exceededTransferLimit:true y datos
    // INCOMPLETOS, sin ningun otro aviso.
    stubFetchOnce({
      ok: true,
      json: async () => ({
        features: [{ attributes: FEATURE_VALIDO }],
        exceededTransferLimit: true,
      }),
    })

    const resultado = await fetchResultadoSismos()

    expect(resultado.truncado).toBe(true)
    expect(resultado.sismos).toHaveLength(1)
  })

  it('expone truncado=false cuando la respuesta viene completa', async () => {
    stubFetchOnce({ ok: true, json: async () => makeArcGisResponse([FEATURE_VALIDO]) })

    const resultado = await fetchResultadoSismos()

    expect(resultado.truncado).toBe(false)
  })

  it('expone truncado=false cuando exceededTransferLimit viene explicitamente en false', async () => {
    stubFetchOnce({
      ok: true,
      json: async () => ({
        features: [{ attributes: FEATURE_VALIDO }],
        exceededTransferLimit: false,
      }),
    })

    const resultado = await fetchResultadoSismos()

    expect(resultado.truncado).toBe(false)
  })

  it('fetchSismos sigue devolviendo Sismo[] plano (contrato que usa useSismos)', async () => {
    stubFetchOnce({
      ok: true,
      json: async () => ({
        features: [{ attributes: FEATURE_VALIDO }],
        exceededTransferLimit: true,
      }),
    })

    const sismos = await fetchSismos()

    expect(Array.isArray(sismos)).toBe(true)
    expect(sismos).toHaveLength(1)
  })
})

// --- Codigos de error tipados ---
//
// El consumidor (useSismos) tiene que decidir QUE mensaje mostrarle a una
// persona segun QUE fallo. Clasificar por regex sobre el texto del mensaje es
// acoplamiento fragil: cambia una tilde y el clasificador deja de coincidir sin
// que ningun test lo note. Por eso el codigo va tipado y aparte del texto.

describe('ErrorIgp: codigos tipados', () => {
  it('marca un fallo de red puro como sin-conexion', async () => {
    // fetch rechaza con TypeError cuando no hay red / DNS caido / CORS duro.
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetchMock)

    const motivo = await motivoDe(fetchSismos())

    expect(esErrorIgp(motivo)).toBe(true)
    expect((motivo as ErrorIgp).codigo).toBe<CodigoErrorIgp>('sin-conexion')
  })

  it('marca el vencimiento del timeout como tiempo-agotado', async () => {
    stubFetchQueNuncaResponde()

    const motivo = await motivoDe(fetchSismos({ timeoutMs: 10 }))

    expect((motivo as ErrorIgp).codigo).toBe<CodigoErrorIgp>('tiempo-agotado')
  })

  it('marca la cancelacion del consumidor como cancelado, NO como error de red', async () => {
    stubFetchQueNuncaResponde()
    const externo = new AbortController()

    const promesa = fetchSismos({ signal: externo.signal, timeoutMs: 60_000 })
    externo.abort()
    const motivo = await motivoDe(promesa)

    // Cancelar al desmontar es comportamiento NORMAL: la UI no debe pintarlo.
    expect((motivo as ErrorIgp).codigo).toBe<CodigoErrorIgp>('cancelado')
    expect((motivo as ErrorIgp).codigo).not.toBe('sin-conexion')
  })

  it('marca un signal ya abortado como cancelado', async () => {
    const externo = new AbortController()
    externo.abort()

    const motivo = await motivoDe(fetchSismos({ signal: externo.signal }))

    expect((motivo as ErrorIgp).codigo).toBe<CodigoErrorIgp>('cancelado')
  })

  it('marca un HTTP no-ok como servicio-no-disponible y conserva el status', async () => {
    stubFetchOnce({ ok: false, status: 503, json: async () => ({}) })

    const motivo = await motivoDe(fetchSismos())

    expect((motivo as ErrorIgp).codigo).toBe<CodigoErrorIgp>('servicio-no-disponible')
    expect((motivo as ErrorIgp).status).toBe(503)
  })

  it('marca un cuerpo de error de ArcGIS (HTTP 200) como error-api', async () => {
    stubFetchOnce({
      ok: true,
      json: async () => ({ error: { code: 400, message: 'Invalid where clause' } }),
    })

    const motivo = await motivoDe(fetchSismos())

    expect((motivo as ErrorIgp).codigo).toBe<CodigoErrorIgp>('error-api')
    expect((motivo as Error).message).toContain('Invalid where clause')
  })

  it('marca una forma inesperada como respuesta-invalida', async () => {
    stubFetchOnce({ ok: true, json: async () => ({ features: 'nope' }) })

    const motivo = await motivoDe(fetchSismos())

    expect((motivo as ErrorIgp).codigo).toBe<CodigoErrorIgp>('respuesta-invalida')
  })

  it('marca un JSON malformado como respuesta-invalida, no como sin-conexion', async () => {
    stubFetchOnce({
      ok: true,
      json: async () => {
        throw new SyntaxError('Unexpected token < in JSON at position 0')
      },
    })

    const motivo = await motivoDe(fetchSismos())

    expect((motivo as ErrorIgp).codigo).toBe<CodigoErrorIgp>('respuesta-invalida')
  })

  it('sigue siendo un Error con mensaje legible (compatibilidad con useSismos)', async () => {
    stubFetchOnce({ ok: false, status: 500, json: async () => ({}) })

    const motivo = await motivoDe(fetchSismos())

    // useSismos hace `motivo instanceof Error ? motivo.message : ...`
    expect(motivo).toBeInstanceOf(Error)
    expect(typeof (motivo as Error).message).toBe('string')
    expect((motivo as Error).message.length).toBeGreaterThan(0)
    expect((motivo as Error).name).toBe('ErrorIgp')
  })

  it('esErrorIgp descarta valores que no son ErrorIgp', () => {
    expect(esErrorIgp(new Error('cualquiera'))).toBe(false)
    expect(esErrorIgp({ codigo: 'sin-conexion' })).toBe(false)
    expect(esErrorIgp(null)).toBe(false)
    expect(esErrorIgp('sin-conexion')).toBe(false)
  })

  it('conserva la causa original para depurar', async () => {
    const causaReal = new TypeError('Failed to fetch')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(causaReal))

    const motivo = await motivoDe(fetchSismos())

    expect((motivo as ErrorIgp).cause).toBe(causaReal)
  })
})

describe('compatibilidad de fetchResultadoSismos con los codigos', () => {
  it('lanza el mismo ErrorIgp tipado que fetchSismos', async () => {
    stubFetchOnce({
      ok: true,
      json: async () => ({ error: { code: 400, message: 'Invalid where clause' } }),
    })

    const motivo = await motivoDe(fetchResultadoSismos())

    expect(esErrorIgp(motivo)).toBe(true)
    expect((motivo as ErrorIgp).codigo).toBe<CodigoErrorIgp>('error-api')
  })
})
