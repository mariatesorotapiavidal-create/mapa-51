import { describe, it, expect } from 'vitest'
import { REPORTES_MUESTRA, TEXTO_MARCA_AGUA } from './reportes.muestra'
import type { ReporteMuestra } from './reportes.muestra'
import {
  AVISO_MODO_PROTOTIPO,
  capaMuestraActiva,
  crearContenidoPopupMuestra,
  reportesMuestraAGeoJson,
} from './muestra.logica'
import type { PropiedadesReporteMuestra } from './muestra.logica'

function reporte(parcial: Partial<ReporteMuestra> = {}): ReporteMuestra {
  return {
    ficticio: true,
    id: 'ficticio-01',
    lat: -12.08542,
    lon: -75.3376,
    fecha: '2026-07-20',
    distrito: 'Ahuac',
    descripcion: 'Vía con grietas',
    foto: '/src/muestra/muestra-01.svg',
    ...parcial,
  }
}

// ---------------------------------------------------------------------------
// El interruptor
//
// Es lo mas importante del prototipo. Sin el, unos datos inventados sobre un
// desastre con fallecidos terminan publicados. Por eso la decision es una
// funcion PURA sobre el entorno: se puede probar sin construir un mapa, y no
// depende de en que modo se este corriendo el test.
// ---------------------------------------------------------------------------
describe('capaMuestraActiva', () => {
  it('esta APAGADA en produccion', () => {
    expect(capaMuestraActiva({ DEV: false })).toBe(false)
  })

  it('esta encendida en desarrollo', () => {
    expect(capaMuestraActiva({ DEV: true })).toBe(true)
  })

  it('sigue apagada en produccion aunque no se declare ninguna variable', () => {
    // El caso por omision de un build real: `DEV` es false y nadie configuro
    // nada. Debe decidir por lo seguro.
    expect(capaMuestraActiva({})).toBe(false)
  })

  it('se puede encender a mano con VITE_REPORTES_MUESTRA=true', () => {
    // Para poder mostrarle el prototipo al dueño en un despliegue. Exige
    // escribir la variable a proposito: no es algo que pase por accidente.
    expect(capaMuestraActiva({ DEV: false, VITE_REPORTES_MUESTRA: 'true' })).toBe(true)
  })

  it('se puede apagar a mano incluso en desarrollo', () => {
    expect(capaMuestraActiva({ DEV: true, VITE_REPORTES_MUESTRA: 'false' })).toBe(false)
  })

  it('ante un valor que no entiende, apaga', () => {
    // Un "1", un "si" o un espacio de mas no encienden nada. La unica forma de
    // encender es escribir exactamente 'true'.
    for (const valor of ['1', 'si', 'TRUE', 'yes', '', ' true']) {
      expect(capaMuestraActiva({ DEV: false, VITE_REPORTES_MUESTRA: valor })).toBe(false)
    }
  })
})

describe('AVISO_MODO_PROTOTIPO', () => {
  it('dice que los puntos con foto son ficticios y no reportes reales', () => {
    expect(AVISO_MODO_PROTOTIPO).toMatch(/fictici/i)
    expect(AVISO_MODO_PROTOTIPO).toMatch(/no son reportes reales/i)
  })
})

describe('reportesMuestraAGeoJson', () => {
  it('devuelve una FeatureCollection de puntos', () => {
    const coleccion = reportesMuestraAGeoJson([reporte()])

    expect(coleccion.type).toBe('FeatureCollection')
    expect(coleccion.features[0].geometry).toEqual({
      type: 'Point',
      coordinates: [-75.3376, -12.08542],
    })
  })

  it('pone lon primero y lat despues, como manda GeoJSON', () => {
    const [lon, lat] = reportesMuestraAGeoJson([reporte({ lon: -75.1, lat: -12.2 })]).features[0]
      .geometry.coordinates

    expect(lon).toBe(-75.1)
    expect(lat).toBe(-12.2)
  })

  it('arrastra la marca de ficticio hasta las properties de la capa', () => {
    // La marca viaja con el dato hasta el ultimo eslabon: el popup la lee de
    // ahi, no de una constante suelta que alguien pueda olvidar.
    const propiedades = reportesMuestraAGeoJson([reporte()]).features[0].properties
    expect(propiedades.ficticio).toBe(true)
  })

  it('lleva descripcion, fecha y foto para el popup', () => {
    const propiedades = reportesMuestraAGeoJson([
      reporte({ descripcion: 'Poste inclinado', fecha: '2026-07-22', foto: '/x.svg' }),
    ]).features[0].properties

    expect(propiedades.descripcion).toBe('Poste inclinado')
    expect(propiedades.fecha).toBe('2026-07-22')
    expect(propiedades.foto).toBe('/x.svg')
  })

  it('muestra la fecha ya formateada como DD/MM/AAAA', () => {
    // Sobre el texto ISO, sin pasar por Date: `new Date('2026-07-20')` es
    // medianoche UTC, y al oeste de Greenwich -Peru incluido- se leeria como el
    // dia anterior. Mismo criterio que formatearFechaIso en App.logica.ts.
    const propiedades = reportesMuestraAGeoJson([reporte({ fecha: '2026-07-20' })]).features[0]
      .properties

    expect(propiedades.fechaLegible).toBe('20/07/2026')
  })

  it('convierte los 8 reportes del prototipo sin perder ninguno', () => {
    expect(reportesMuestraAGeoJson(REPORTES_MUESTRA).features).toHaveLength(8)
  })

  it('con la lista vacia devuelve una coleccion vacia, no revienta', () => {
    expect(reportesMuestraAGeoJson([])).toEqual({ type: 'FeatureCollection', features: [] })
  })
})

describe('crearContenidoPopupMuestra', () => {
  function propiedades(
    parcial: Partial<PropiedadesReporteMuestra> = {},
  ): PropiedadesReporteMuestra {
    return {
      ficticio: true,
      id: 'ficticio-03',
      descripcion: 'Muro perimetral caído',
      fecha: '2026-07-21',
      fechaLegible: '21/07/2026',
      foto: '/src/muestra/muestra-03.svg',
      ...parcial,
    }
  }

  it('muestra la miniatura de la foto', () => {
    const contenido = crearContenidoPopupMuestra(propiedades())
    const img = contenido.querySelector('img')

    expect(img).not.toBeNull()
    expect(img?.getAttribute('src')).toBe('/src/muestra/muestra-03.svg')
  })

  it('describe la imagen para quien no la ve, y aclara que es ficticia', () => {
    const img = crearContenidoPopupMuestra(propiedades()).querySelector('img')

    expect(img?.getAttribute('alt')).toMatch(/fictici/i)
    expect(img?.getAttribute('alt')).toContain('Muro perimetral caído')
  })

  it('muestra la descripcion y la fecha legible', () => {
    const texto = crearContenidoPopupMuestra(propiedades()).textContent ?? ''

    expect(texto).toContain('Muro perimetral caído')
    expect(texto).toContain('21/07/2026')
  })

  it('lleva un distintivo de muestra ficticia bien visible', () => {
    const contenido = crearContenidoPopupMuestra(propiedades())

    expect(contenido.textContent).toContain(TEXTO_MARCA_AGUA)
  })

  it('NUNCA muestra la fecha ISO cruda, que se puede leer como dato verificado', () => {
    const texto = crearContenidoPopupMuestra(propiedades()).textContent ?? ''

    expect(texto).not.toContain('2026-07-21')
  })

  it('escribe el texto como DOM, no como HTML: nada se interpreta como marcado', () => {
    // Mismo criterio que crearContenidoPopup para la referencia del IGP. Hoy
    // los datos son nuestros, pero este popup es el molde del popup real, que
    // va a recibir texto escrito por terceros.
    const contenido = crearContenidoPopupMuestra(
      propiedades({ descripcion: '<img src=x onerror=alert(1)>' }),
    )

    expect(contenido.querySelectorAll('img')).toHaveLength(1)
    expect(contenido.textContent).toContain('<img src=x onerror=alert(1)>')
  })
})
