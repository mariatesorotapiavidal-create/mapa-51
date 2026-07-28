import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchSismos } from './client'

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
    expect(url.searchParams.get('where')).toBe("ref LIKE '%Chupaca%'")
    expect(url.searchParams.get('where')).not.toContain('departamento')
    expect(url.searchParams.get('returnGeometry')).toBe('false')
    expect(url.searchParams.get('f')).toBe('json')
  })

  it('parsea una respuesta valida y devuelve Sismo[] normalizado', async () => {
    stubFetchOnce({
      ok: true,
      json: async () =>
        makeArcGisResponse([
          {
            objectid: 1,
            fecha: Date.UTC(2026, 6, 18),
            hora: '21:24:34',
            lat: -12.12,
            lon: -75.28,
            prof: 24,
            magnitud: 5.1,
            ref: '7 km al S de Chupaca, Chupaca - Junín',
            int_: 'IV-V Chupaca',
            departamento: null,
          },
        ]),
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
          {
            objectid: 1,
            fecha: Date.UTC(2026, 6, 18),
            hora: '21:24:34',
            lat: -12.12,
            lon: -75.28,
            prof: 24,
            magnitud: 5.1,
            ref: '7 km al S de Chupaca, Chupaca - Junín',
            int_: 'IV-V Chupaca',
            departamento: null,
          },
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
