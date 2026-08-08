import { describe, it, expect } from 'vitest'
import { DISTRITOS_GEOJSON } from '../data/distritos'
import type { DistritosFeatureCollection, FeatureDistrito } from '../data/distritos'
import { SISMO_PRINCIPAL, SISMO_PRINCIPAL_PRELIMINAR } from '../data/evento'
import type { Sismo } from '../lib/igp/types'
import {
  ATRIBUCION,
  AVISO_DATOS_TRUNCADOS,
  EPICENTRO,
  EPICENTRO_PRELIMINAR,
  ESTILO_MAPA_URL,
  ESTILO_RESPALDO,
  ID_CAPA_DISTRITOS_BORDE,
  ID_CAPA_DISTRITOS_PUNTO,
  ID_CAPA_DISTRITOS_RELLENO,
  ID_CAPA_EPICENTRO,
  ID_CAPA_EPICENTRO_PRELIMINAR,
  ID_CAPA_REPLICAS,
  ITEMS_LEYENDA,
  MENSAJES_ERROR_MAPA,
  MS_ESPERA_MAPA_BASE,
  boundsCentradosEnEpicentro,
  clasificarDistritos,
  clasificarErrorMapa,
  crearContenidoPopup,
  formatearInstante,
  mensajeDeErrorMapa,
  radioPorMagnitud,
  sismosAGeoJson,
} from './Mapa.logica'

// ---------------------------------------------------------------------------
// Datos de apoyo
// ---------------------------------------------------------------------------
function sismo(parcial: Partial<Sismo> = {}): Sismo {
  return {
    id: 1,
    // normalize.ts guarda la hora LOCAL peruana en los campos UTC del Date.
    instante: new Date(Date.UTC(2026, 6, 18, 21, 24, 34)),
    lat: -12.12,
    lon: -75.28,
    profundidadKm: 24,
    magnitud: 5.1,
    referencia: '7 km al S de Chupaca, Chupaca - Junín',
    intensidad: 'IV-V Chupaca',
    ...parcial,
  }
}

function coleccionDistritos(features: FeatureDistrito[]): DistritosFeatureCollection {
  return { type: 'FeatureCollection', features }
}

function distritoFalso(
  nombre: string,
  geometry: FeatureDistrito['geometry'],
): FeatureDistrito {
  return {
    type: 'Feature',
    geometry,
    // Se castea porque este doble solo necesita `nombre`: el resto de
    // PropiedadesDistrito no participa en la clasificacion (a proposito).
    properties: { nombre } as FeatureDistrito['properties'],
  }
}

// ---------------------------------------------------------------------------
// Mapa base y respaldo
// ---------------------------------------------------------------------------
describe('ESTILO_MAPA_URL', () => {
  it('no lleva API key ni token en la URL', () => {
    expect(ESTILO_MAPA_URL).not.toMatch(/(api_?key|access_?token|[?&]key=)/i)
  })

  it('no le pega a los tiles crudos de OSM, que prohiben este uso', () => {
    expect(ESTILO_MAPA_URL).not.toContain('tile.openstreetmap.org')
  })
})

describe('ATRIBUCION', () => {
  it('acredita a OpenStreetMap con enlace a la licencia, que es obligacion de la ODbL', () => {
    expect(ATRIBUCION).toContain('OpenStreetMap')
    expect(ATRIBUCION).toContain('openstreetmap.org/copyright')
    expect(ATRIBUCION).toContain('ODbL')
  })
})

describe('ESTILO_RESPALDO', () => {
  it('no pide NADA por la red: si el problema es la red, no puede depender de ella', () => {
    const serializado = JSON.stringify(ESTILO_RESPALDO)

    expect(serializado).not.toMatch(/https?:|\/\//)
    expect(ESTILO_RESPALDO.sources).toEqual({})
    expect(ESTILO_RESPALDO).not.toHaveProperty('sprite')
    expect(ESTILO_RESPALDO).not.toHaveProperty('glyphs')
  })

  it('es un estilo valido de MapLibre con un fondo liso', () => {
    expect(ESTILO_RESPALDO.version).toBe(8)
    expect(ESTILO_RESPALDO.layers).toHaveLength(1)
    expect(ESTILO_RESPALDO.layers[0].type).toBe('background')
  })
})

// ---------------------------------------------------------------------------
// Los dos epicentros
// ---------------------------------------------------------------------------
describe('EPICENTRO y EPICENTRO_PRELIMINAR', () => {
  it('el principal sale de la solucion REVISADA, no de la preliminar', () => {
    expect(EPICENTRO.lat).toBe(SISMO_PRINCIPAL.latitud)
    expect(EPICENTRO.lon).toBe(SISMO_PRINCIPAL.longitud)
  })

  it('el preliminar sale de la solucion de la API que replico la prensa', () => {
    expect(EPICENTRO_PRELIMINAR.lat).toBe(SISMO_PRINCIPAL_PRELIMINAR.latitud)
    expect(EPICENTRO_PRELIMINAR.lon).toBe(SISMO_PRINCIPAL_PRELIMINAR.longitud)
  })

  it('son puntos DISTINTOS, que es justamente por lo que se muestran los dos', () => {
    expect(EPICENTRO_PRELIMINAR).not.toEqual(EPICENTRO)
  })
})

describe('boundsCentradosEnEpicentro con los dos epicentros', () => {
  it('el encuadre inicial tambien contiene al epicentro preliminar', () => {
    // Estan a ~7 km: si el preliminar quedara fuera del encuadre, el usuario
    // veria un anillo suelto sin su pareja y no entenderia la discrepancia.
    const [[oeste, sur], [este, norte]] = boundsCentradosEnEpicentro(DISTRITOS_GEOJSON)

    expect(EPICENTRO_PRELIMINAR.lon).toBeGreaterThanOrEqual(oeste)
    expect(EPICENTRO_PRELIMINAR.lon).toBeLessThanOrEqual(este)
    expect(EPICENTRO_PRELIMINAR.lat).toBeGreaterThanOrEqual(sur)
    expect(EPICENTRO_PRELIMINAR.lat).toBeLessThanOrEqual(norte)
  })
})

describe('AVISO_DATOS_TRUNCADOS', () => {
  it('dice en español que faltan sismos, sin jerga de paginacion', () => {
    expect(AVISO_DATOS_TRUNCADOS).not.toMatch(
      /truncad|paginac|exceeded|transfer|limit|arcgis|offset/i,
    )
    expect(AVISO_DATOS_TRUNCADOS).toMatch(/incompleta|no.{0,15}todos/i)
    expect(AVISO_DATOS_TRUNCADOS).toMatch(/^[A-ZÁÉÍÓÚÑ].*\.$/s)
  })
})

describe('MS_ESPERA_MAPA_BASE', () => {
  it('da margen a una red mala sin dejar la pagina en blanco', () => {
    // Ni tan corto que mate un 3G lento, ni tan largo que la persona se vaya.
    expect(MS_ESPERA_MAPA_BASE).toBeGreaterThanOrEqual(4000)
    expect(MS_ESPERA_MAPA_BASE).toBeLessThanOrEqual(15_000)
  })
})

// ---------------------------------------------------------------------------
// Errores de MapLibre
// ---------------------------------------------------------------------------
describe('clasificarErrorMapa', () => {
  it('reconoce un fallo de WebGL, que no depende de la red ni se arregla recargando', () => {
    expect(clasificarErrorMapa(new Error('Failed to initialize WebGL context'), false)).toBe(
      'webgl',
    )
    expect(clasificarErrorMapa(new Error('WebGL context lost'), true)).toBe('webgl')
  })

  it('con el mapa base sin cargar, cualquier fallo significa "no hay mapa"', () => {
    expect(clasificarErrorMapa(new Error('AJAXError: Not Found (404)'), false)).toBe('mapa-base')
  })

  it('con el mapa base ya cargado, el mismo fallo es solo un pedazo que falto', () => {
    expect(clasificarErrorMapa(new Error('AJAXError: Not Found (404)'), true)).toBe('recurso')
  })

  it('no lanza con valores que no son Error', () => {
    expect(clasificarErrorMapa(undefined, false)).toBe('mapa-base')
    expect(clasificarErrorMapa(null, true)).toBe('recurso')
    expect(clasificarErrorMapa({ status: 404 }, true)).toBe('recurso')
  })
})

describe('MENSAJES_ERROR_MAPA', () => {
  it('son frases en español, sin jerga tecnica ni ingles', () => {
    for (const mensaje of Object.values(MENSAJES_ERROR_MAPA)) {
      expect(mensaje).not.toMatch(/webgl|ajax|fetch|error|status|http|404|undefined|null/i)
      expect(mensaje).toMatch(/^[A-ZÁÉÍÓÚÑ].*\.$/s)
    }
  })

  it('cuando no hay mapa base, dice que los datos SI se siguen viendo', () => {
    // Es la promesa que sostiene todo el respaldo: si el mensaje dijera que no
    // hay nada, la persona cerraria la pagina teniendo la informacion delante.
    expect(MENSAJES_ERROR_MAPA['mapa-base']).toMatch(/distritos/i)
    expect(MENSAJES_ERROR_MAPA['mapa-base']).toMatch(/sismos/i)
  })

  it('distingue los tres casos', () => {
    expect(new Set(Object.values(MENSAJES_ERROR_MAPA)).size).toBe(3)
  })
})

describe('mensajeDeErrorMapa', () => {
  it('devuelve el mensaje de la familia que clasifico', () => {
    expect(mensajeDeErrorMapa(new Error('WebGL not supported'), false)).toBe(
      MENSAJES_ERROR_MAPA.webgl,
    )
    expect(mensajeDeErrorMapa(new Error('Not Found'), false)).toBe(
      MENSAJES_ERROR_MAPA['mapa-base'],
    )
  })
})

// ---------------------------------------------------------------------------
// Logica pura de dibujo
// ---------------------------------------------------------------------------
describe('radioPorMagnitud', () => {
  it('crece cuando crece la magnitud', () => {
    expect(radioPorMagnitud(3.4)).toBeLessThan(radioPorMagnitud(5.1))
    expect(radioPorMagnitud(2)).toBeLessThan(radioPorMagnitud(3.4))
  })

  it('nunca devuelve un radio menor al minimo, ni siquiera con magnitudes muy bajas', () => {
    expect(radioPorMagnitud(0.5)).toBe(radioPorMagnitud(-3))
    expect(radioPorMagnitud(-3)).toBeGreaterThan(0)
  })

  it('satura en un radio maximo para que un sismo grande no tape el mapa', () => {
    expect(radioPorMagnitud(9.5)).toBe(radioPorMagnitud(20))
  })

  it('calcula valores concretos segun la escala documentada', () => {
    expect(radioPorMagnitud(2)).toBeCloseTo(5, 5)
    expect(radioPorMagnitud(3.5)).toBeCloseTo(11, 5)
    expect(radioPorMagnitud(5.1)).toBeCloseTo(17.4, 5)
  })
})

describe('formatearInstante', () => {
  it('lee los componentes UTC, porque normalize.ts guardo ahi la hora local peruana', () => {
    const texto = formatearInstante(new Date(Date.UTC(2026, 6, 18, 21, 24, 34)))
    expect(texto).toBe('18/07/2026, 21:24:34')
  })
})

describe('sismosAGeoJson', () => {
  it('produce una feature Point por sismo con el radio ya calculado', () => {
    const coleccion = sismosAGeoJson([sismo({ id: 7, magnitud: 3.5 })])

    expect(coleccion.type).toBe('FeatureCollection')
    expect(coleccion.features).toHaveLength(1)

    const feature = coleccion.features[0]
    expect(feature.geometry).toEqual({ type: 'Point', coordinates: [-75.28, -12.12] })
    expect(feature.properties.id).toBe(7)
    expect(feature.properties.magnitud).toBe(3.5)
    expect(feature.properties.profundidadKm).toBe(24)
    expect(feature.properties.referencia).toBe('7 km al S de Chupaca, Chupaca - Junín')
    expect(feature.properties.radio).toBeCloseTo(radioPorMagnitud(3.5), 5)
    expect(feature.properties.fechaHora).toBe('18/07/2026, 21:24:34')
  })

  it('devuelve una coleccion vacia con lista vacia, para poder limpiar la capa', () => {
    expect(sismosAGeoJson([])).toEqual({ type: 'FeatureCollection', features: [] })
  })
})

describe('clasificarDistritos', () => {
  it('clasifica los 7 distritos reales como poligonos, ninguno sin geometria', () => {
    const { poligonos, puntos, sinGeometria } = clasificarDistritos(DISTRITOS_GEOJSON)

    expect(poligonos).toHaveLength(7)
    expect(puntos).toHaveLength(0)
    expect(sinGeometria).toHaveLength(0)
  })

  it('manda a "sin geometria" las features sin geometry, sin lanzar', () => {
    const coleccion = coleccionDistritos([
      distritoFalso('Con poligono', {
        type: 'Polygon',
        coordinates: [
          [
            [-75.3, -12.2],
            [-75.2, -12.2],
            [-75.2, -12.1],
            [-75.3, -12.2],
          ],
        ],
      }),
      distritoFalso('Sin dato', null),
    ])

    const { poligonos, sinGeometria } = clasificarDistritos(coleccion)

    expect(poligonos).toHaveLength(1)
    expect(sinGeometria.map((f) => f.properties.nombre)).toEqual(['Sin dato'])
  })

  it('separa las features que solo tienen punto', () => {
    const coleccion = coleccionDistritos([
      distritoFalso('Solo punto', { type: 'Point', coordinates: [-75.3, -12.2] }),
    ])

    const { poligonos, puntos, sinGeometria } = clasificarDistritos(coleccion)

    expect(puntos.map((f) => f.properties.nombre)).toEqual(['Solo punto'])
    expect(poligonos).toHaveLength(0)
    expect(sinGeometria).toHaveLength(0)
  })

  it('clasifica por la geometria real y no por properties.disponible', () => {
    // Regresion: distritos.ts entra el .json con `as unknown as`, asi que
    // TypeScript no garantiza que `properties.disponible` exista. Ya paso una
    // vez que el .json usara otro nombre y el booleano llegara `undefined`;
    // clasificar por el habria dejado los 7 distritos sin dibujar.
    const feature = distritoFalso('Sin la propiedad disponible', {
      type: 'Polygon',
      coordinates: [
        [
          [-75.3, -12.2],
          [-75.2, -12.2],
          [-75.2, -12.1],
          [-75.3, -12.2],
        ],
      ],
    })
    expect(feature.properties.disponible).toBeUndefined()

    const { poligonos } = clasificarDistritos(coleccionDistritos([feature]))

    expect(poligonos).toHaveLength(1)
  })
})

describe('boundsCentradosEnEpicentro', () => {
  it('devuelve un rectangulo cuyo centro es exactamente el epicentro', () => {
    const [[oeste, sur], [este, norte]] = boundsCentradosEnEpicentro(DISTRITOS_GEOJSON)

    expect((oeste + este) / 2).toBeCloseTo(EPICENTRO.lon, 10)
    expect((sur + norte) / 2).toBeCloseTo(EPICENTRO.lat, 10)
  })

  it('contiene todos los vertices de los 7 distritos en emergencia', () => {
    const [[oeste, sur], [este, norte]] = boundsCentradosEnEpicentro(DISTRITOS_GEOJSON)

    const recorrer = (coords: unknown): void => {
      if (Array.isArray(coords) && typeof coords[0] === 'number') {
        const [lon, lat] = coords as [number, number]
        expect(lon).toBeGreaterThanOrEqual(oeste)
        expect(lon).toBeLessThanOrEqual(este)
        expect(lat).toBeGreaterThanOrEqual(sur)
        expect(lat).toBeLessThanOrEqual(norte)
        return
      }
      for (const hijo of coords as unknown[]) recorrer(hijo)
    }

    for (const feature of DISTRITOS_GEOJSON.features) {
      if (feature.geometry) recorrer(feature.geometry.coordinates)
    }
  })
})

describe('crearContenidoPopup', () => {
  const propiedades = {
    fechaHora: '18/07/2026, 21:24:34',
    magnitud: 5.1,
    profundidadKm: 24,
    referencia: '7 km al S de Chupaca, Chupaca - Junín',
  }

  it('muestra fecha y hora, magnitud, profundidad y referencia', () => {
    const texto = crearContenidoPopup(propiedades).textContent ?? ''

    expect(texto).toContain('18/07/2026, 21:24:34')
    expect(texto).toContain('5.1')
    expect(texto).toContain('24')
    expect(texto).toContain('km')
    expect(texto).toContain('7 km al S de Chupaca, Chupaca - Junín')
  })

  it('no interpreta como HTML el texto que viene de la API del IGP', () => {
    const contenido = crearContenidoPopup({
      ...propiedades,
      referencia: '<img src=x onerror="alert(1)"><script>alert(1)</script>',
    })

    expect(contenido.querySelector('script')).toBeNull()
    expect(contenido.querySelector('img')).toBeNull()
    expect(contenido.textContent).toContain('<script>alert(1)</script>')
  })
})

// ---------------------------------------------------------------------------
// Leyenda interactiva
//
// El modelo de la leyenda vive en la logica para poder afirmar aca -sin montar
// WebGL- que cada grupo apaga EXACTAMENTE las capas que dice. Si alguien agrega
// una capa nueva y se olvida de la leyenda, o cambia un id, esto se pone rojo.
// ---------------------------------------------------------------------------
describe('ITEMS_LEYENDA', () => {
  it('lista los cuatro grupos de datos reales, en orden', () => {
    expect(ITEMS_LEYENDA.map((item) => item.id)).toEqual([
      'epicentro',
      'epicentro-preliminar',
      'sismos',
      'distritos',
    ])
  })

  it('cada grupo trae etiqueta, marca y al menos una capa', () => {
    for (const item of ITEMS_LEYENDA) {
      expect(item.etiqueta).toBeTruthy()
      expect(item.marca).toBeTruthy()
      expect(item.capas.length).toBeGreaterThan(0)
    }
  })

  it('mapea cada grupo con la capa real que monta el mapa', () => {
    const capasPorId = Object.fromEntries(ITEMS_LEYENDA.map((item) => [item.id, item.capas]))
    expect(capasPorId.epicentro).toContain(ID_CAPA_EPICENTRO)
    expect(capasPorId['epicentro-preliminar']).toContain(ID_CAPA_EPICENTRO_PRELIMINAR)
    expect(capasPorId.sismos).toContain(ID_CAPA_REPLICAS)
  })

  it('el grupo de distritos gobierna sus TRES capas a la vez', () => {
    const distritos = ITEMS_LEYENDA.find((item) => item.id === 'distritos')
    expect(distritos?.capas).toEqual([
      ID_CAPA_DISTRITOS_RELLENO,
      ID_CAPA_DISTRITOS_BORDE,
      ID_CAPA_DISTRITOS_PUNTO,
    ])
  })

  it('no repite ids de grupo ni de capa entre grupos', () => {
    const ids = ITEMS_LEYENDA.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)

    const capas = ITEMS_LEYENDA.flatMap((item) => item.capas)
    expect(new Set(capas).size).toBe(capas.length)
  })
})
