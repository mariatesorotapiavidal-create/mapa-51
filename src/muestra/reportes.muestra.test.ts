import { describe, it, expect } from 'vitest'
import { DISTRITOS_GEOJSON } from '../data/distritos'
import type { FeatureDistrito } from '../data/distritos'
import { REPORTES_MUESTRA, TEXTO_MARCA_AGUA } from './reportes.muestra'

/**
 * El texto crudo de los 8 SVG de esta carpeta.
 *
 * Se leen con `import.meta.glob` de Vite y NO con node:fs a proposito:
 * tsconfig.app.json no incluye los tipos de Node, y agregarlos para este
 * archivo desechable expondria los globals de Node (`process`, `Buffer`) a todo
 * el codigo de la aplicacion, que corre en un navegador. La garantia de tipos
 * del proyecto no se afloja por una maqueta.
 *
 * Ademas el glob es MAS fuerte para lo que hay que probar: toma los archivos
 * que de verdad existen en la carpeta, asi que si alguien agrega un noveno SVG
 * a escondidas, tambien queda sujeto a estas comprobaciones.
 */
const SVGS_EN_CARPETA = import.meta.glob<string>('./*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
})

// ---------------------------------------------------------------------------
// Ray casting, reimplementado aca a proposito.
//
// El test NO debe reutilizar la funcion que produjo los puntos: eso solo
// comprobaria que la funcion es consistente consigo misma. Esta es una
// implementacion independiente del clasico "par/impar de cruces", que responde
// la unica pregunta que importa: ¿este punto cae DENTRO del distrito real?
// ---------------------------------------------------------------------------
function dentroDelAnillo(anillo: number[][], lon: number, lat: number): boolean {
  let adentro = false
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i]
    const [xj, yj] = anillo[j]
    const cruza = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    if (cruza) adentro = !adentro
  }
  return adentro
}

function dentroDelDistrito(distrito: FeatureDistrito, lon: number, lat: number): boolean {
  const geometria = distrito.geometry
  if (geometria?.type !== 'Polygon') return false
  return dentroDelAnillo(geometria.coordinates[0], lon, lat)
}

function distritosQueContienen(lon: number, lat: number): FeatureDistrito[] {
  return DISTRITOS_GEOJSON.features.filter((distrito) => dentroDelDistrito(distrito, lon, lat))
}

function leerSvgs(): Array<{ archivo: string; contenido: string }> {
  return Object.entries(SVGS_EN_CARPETA).map(([archivo, contenido]) => ({ archivo, contenido }))
}

describe('REPORTES_MUESTRA', () => {
  it('trae los 8 reportes del prototipo', () => {
    expect(REPORTES_MUESTRA).toHaveLength(8)
  })

  it('marca CADA reporte como ficticio, sin excepcion', () => {
    for (const reporte of REPORTES_MUESTRA) {
      expect(reporte.ficticio).toBe(true)
    }
  })

  it('no repite ids', () => {
    const ids = REPORTES_MUESTRA.map((reporte) => reporte.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('lleva "ficticio" en el id, para que se note en cualquier log o URL', () => {
    for (const reporte of REPORTES_MUESTRA) {
      expect(reporte.id).toMatch(/ficticio/i)
    }
  })

  // -------------------------------------------------------------------------
  // Coordenadas
  //
  // El prototipo es sobre el LAYOUT: si los puntos caen en el vacio no se ve
  // nada de lo que se quiere evaluar. Cada coordenada salio de un barrido sobre
  // el poligono real de OSM, no de un numero elegido a ojo.
  // -------------------------------------------------------------------------
  it('cae dentro de un distrito real declarado en emergencia', () => {
    for (const reporte of REPORTES_MUESTRA) {
      const contenedores = distritosQueContienen(reporte.lon, reporte.lat)
      expect(
        contenedores.map((distrito) => distrito.properties.nombre),
        `el reporte ${reporte.id} no cae dentro de ningun distrito`,
      ).not.toHaveLength(0)
    }
  })

  it('declara el distrito que de verdad lo contiene', () => {
    for (const reporte of REPORTES_MUESTRA) {
      const nombres = distritosQueContienen(reporte.lon, reporte.lat).map(
        (distrito) => distrito.properties.nombre,
      )
      expect(nombres).toContain(reporte.distrito)
    }
  })

  it('reparte los puntos entre los 7 distritos, para que el mapa no se vea vacio', () => {
    const distritos = new Set(REPORTES_MUESTRA.map((reporte) => reporte.distrito))
    expect(distritos.size).toBe(DISTRITOS_GEOJSON.features.length)
  })

  it('fecha los reportes despues del sismo, en formato ISO local', () => {
    for (const reporte of REPORTES_MUESTRA) {
      expect(reporte.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(reporte.fecha >= '2026-07-18').toBe(true)
    }
  })

  it('describe el dano en español y en una frase corta', () => {
    for (const reporte of REPORTES_MUESTRA) {
      expect(reporte.descripcion.trim().length).toBeGreaterThan(0)
      expect(reporte.descripcion.length).toBeLessThanOrEqual(60)
    }
  })
})

// ---------------------------------------------------------------------------
// Las imagenes
//
// RESTRICCION INNEGOCIABLE del proyecto: esto documenta un desastre con 5
// personas fallecidas. Una imagen de muestra que pueda pasar por foto real de
// Chupaca, sacada de contexto en una captura de pantalla, convertiria al
// proyecto en fuente de la desinformacion que existe para combatir.
//
// Por eso los tests de abajo no son cosmeticos: son la barrera que impide que
// alguien reemplace un SVG sintetico por una fotografia.
// ---------------------------------------------------------------------------
describe('imagenes de muestra', () => {
  it('hay una imagen por reporte', () => {
    expect(leerSvgs()).toHaveLength(REPORTES_MUESTRA.length)
  })

  // El bundler decide como sirve un asset chico: los SVG de esta carpeta pesan
  // ~1.5 KB, o sea por debajo del `assetsInlineLimit` de Vite, y salen como
  // data URI en vez de como ruta a un archivo. Las dos formas son validas y
  // pueden cambiar con la configuracion, asi que el test NO se ata a una: se
  // ata a lo que de verdad importa, que es que la imagen sea un SVG sintetico
  // nuestro y no una fotografia venida de cualquier lado.
  const esSvgInline = (foto: string): boolean => foto.startsWith('data:image/svg+xml')

  it('cada reporte apunta a un SVG, servido inline o como archivo', () => {
    for (const reporte of REPORTES_MUESTRA) {
      const esArchivoSvg = /\.svg(\?.*)?$/.test(reporte.foto)
      expect(esSvgInline(reporte.foto) || esArchivoSvg, `foto invalida en ${reporte.id}`).toBe(
        true,
      )
    }
  })

  it('NUNCA apunta a un formato de fotografia', () => {
    for (const reporte of REPORTES_MUESTRA) {
      expect(reporte.foto, `${reporte.id} apunta a un raster`).not.toMatch(
        /\.(jpe?g|png|webp|avif|heic|gif)\b|image\/(jpeg|png|webp|avif|heic|gif)/i,
      )
    }
  })

  it('NUNCA trae la imagen de un servidor externo', () => {
    // Una URL remota es una imagen que nadie de este repo controla: hoy puede
    // ser un SVG y mañana la foto que a alguien se le ocurra dejar ahi.
    for (const reporte of REPORTES_MUESTRA) {
      expect(reporte.foto, `${reporte.id} pide una imagen remota`).not.toMatch(/^https?:/i)
    }
  })

  it('si viaja inline, el SVG embebido sigue llevando la marca de agua', () => {
    // Garantia mas dura que mirar la extension: lo que de verdad llega al
    // navegador -los bytes que el bundler metio en el bundle- se decodifica y
    // se comprueba que dice "MUESTRA FICTICIA".
    for (const reporte of REPORTES_MUESTRA) {
      if (!esSvgInline(reporte.foto)) continue

      // `atob` y no Buffer: mismo motivo que el glob de arriba, no se meten
      // tipos de Node en la configuracion de la app. Devuelve latin1, que
      // alcanza de sobra porque los dos textos que se buscan son ASCII puro.
      const svg = atob(reporte.foto.split(',')[1])
      expect(svg, `${reporte.id} perdio la marca al empaquetarse`).toContain(TEXTO_MARCA_AGUA)
      expect(svg).toContain('NO ES UNA FOTO REAL')
    }
  })

  it('no repite imagen: el mapa tiene que verse variado', () => {
    const fotos = REPORTES_MUESTRA.map((reporte) => reporte.foto)
    expect(new Set(fotos).size).toBe(fotos.length)
  })

  it('escribe "MUESTRA FICTICIA" DENTRO de la propia imagen', () => {
    for (const { archivo, contenido } of leerSvgs()) {
      expect(contenido, `${archivo} no dice ${TEXTO_MARCA_AGUA}`).toContain(TEXTO_MARCA_AGUA)
    }
  })

  it('escribe tambien "NO ES UNA FOTO REAL" dentro de la imagen', () => {
    for (const { archivo, contenido } of leerSvgs()) {
      expect(contenido, `${archivo} no lo aclara`).toContain('NO ES UNA FOTO REAL')
    }
  })

  it('lleva una franja diagonal que la hace inconfundible con una fotografia', () => {
    for (const { archivo, contenido } of leerSvgs()) {
      expect(contenido, `${archivo} no tiene franja diagonal`).toMatch(/rotate\(-?\d/)
    }
  })

  it('es 100% sintetica: ni imagenes embebidas ni recursos externos', () => {
    for (const { archivo, contenido } of leerSvgs()) {
      // <image href="data:image/jpeg;base64,..."> seria exactamente la puerta
      // por la que entraria una fotografia disfrazada de SVG.
      expect(contenido, `${archivo} embebe una imagen`).not.toMatch(/<image\b/i)
      expect(contenido, `${archivo} trae base64`).not.toContain('base64')
      expect(contenido, `${archivo} pide un recurso externo`).not.toMatch(/https?:\/\/(?!www\.w3\.org)/)
    }
  })

  it('no usa filtros ni degradados que simulen textura fotografica', () => {
    for (const { archivo, contenido } of leerSvgs()) {
      expect(contenido, `${archivo} usa feTurbulence`).not.toMatch(/feTurbulence|feImage/i)
    }
  })

  it('pesa poco: son formas planas, no una foto disfrazada', () => {
    for (const { archivo, contenido } of leerSvgs()) {
      expect(contenido.length, `${archivo} es sospechosamente grande`).toBeLessThan(6000)
    }
  })
})
