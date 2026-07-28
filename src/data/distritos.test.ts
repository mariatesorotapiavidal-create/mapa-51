import { describe, expect, it } from 'vitest'

import { DISTRITOS_EMERGENCIA } from './evento'
import {
  DISTRITOS_GEOJSON,
  buscarDistritoGeo,
  type FeatureDistrito,
  type GeometriaDistrito,
} from './distritos'

// Por que existe este archivo:
// `distritos.ts` importa el .json y lo castea con `as unknown as DistritosFeatureCollection`.
// Ese cast le MIENTE al compilador: si manana alguien regenera distritos.geo.json con otro
// esquema, TypeScript no dira absolutamente nada y el error aparecera en runtime como
// `undefined` silencioso. Estos tests son el unico guardian de ese contrato.
// Ya paso una vez: dos agentes escribieron el archivo con esquemas distintos.

/** Aplana las coordenadas de cualquier geometria a una lista de pares [lon, lat]. */
function extraerCoordenadas(geometria: GeometriaDistrito): [number, number][] {
  switch (geometria.type) {
    case 'Point':
      return [geometria.coordinates]
    case 'Polygon':
      return geometria.coordinates.flat() as [number, number][]
    case 'MultiPolygon':
      return geometria.coordinates.flat(2) as [number, number][]
  }
}

const CAMPOS_REQUERIDOS = [
  'nombre',
  'provincia',
  'departamento',
  'decreto',
  'fuenteGeometria',
  'tipoGeometria',
  'osmType',
  'osmId',
  'adminLevel',
  'disponible',
] as const

// Relation ids de OSM verificados en vivo el 2026-07-28 (import del MINAM).
const OSM_RELATION_IDS: Record<string, number> = {
  'Chongos Bajo': 1948285,
  'San Juan de Iscos': 1948362,
  Chupuro: 1948287,
  Viques: 1948385,
  Huacrapuquio: 1948299,
  Ahuac: 1948271,
  Huayucachi: 1948310,
}

describe('distritos.geo.json — contrato con el tipo declarado', () => {
  it('es un FeatureCollection con exactamente los 7 distritos en emergencia', () => {
    expect(DISTRITOS_GEOJSON.type).toBe('FeatureCollection')
    expect(DISTRITOS_GEOJSON.features).toHaveLength(7)
  })

  it('cada feature declara TODOS los campos del tipo (guardian del cast)', () => {
    for (const feature of DISTRITOS_GEOJSON.features) {
      for (const campo of CAMPOS_REQUERIDOS) {
        expect(
          feature.properties[campo],
          `"${feature.properties.nombre}" no declara "${campo}": el .json se desalineo del tipo`,
        ).toBeDefined()
      }
    }
  })

  it('respeta los tipos primitivos declarados', () => {
    for (const { properties } of DISTRITOS_GEOJSON.features) {
      expect(typeof properties.nombre).toBe('string')
      expect(typeof properties.osmId).toBe('number')
      expect(typeof properties.adminLevel).toBe('number')
      expect(typeof properties.disponible).toBe('boolean')
      expect(properties.departamento).toBe('Junín')
      expect(properties.osmType).toBe('relation')
    }
  })
})

describe('distritos.geo.json — coherencia con evento.ts', () => {
  it('los nombres coinciden exactamente con DISTRITOS_EMERGENCIA', () => {
    const enGeoJson = DISTRITOS_GEOJSON.features.map((f) => f.properties.nombre).sort()
    const enEvento = DISTRITOS_EMERGENCIA.map((d) => d.nombre).sort()

    expect(enGeoJson).toEqual(enEvento)
  })

  it('provincia y decreto coinciden entre ambas fuentes', () => {
    for (const distrito of DISTRITOS_EMERGENCIA) {
      const feature = buscarDistritoGeo(distrito.nombre)

      expect(feature, `falta la geometria de "${distrito.nombre}"`).toBeDefined()
      expect(feature?.properties.provincia).toBe(distrito.provincia)
      expect(feature?.properties.decreto).toBe(distrito.decreto)
    }
  })
})

describe('distritos.geo.json — validez geografica', () => {
  // Este test existe por un caso real: el articulo de Wikipedia sobre este sismo publico
  // el epicentro en latitud NORTE (14.691, -92.886), que cae frente a Chiapas, Mexico.
  // Ninguna coordenada de este proyecto puede tener latitud positiva.
  it('ninguna coordenada tiene latitud positiva (Peru esta en el hemisferio sur)', () => {
    for (const feature of DISTRITOS_GEOJSON.features) {
      if (!feature.geometry) continue

      for (const [, lat] of extraerCoordenadas(feature.geometry)) {
        expect(lat, `"${feature.properties.nombre}" tiene latitud positiva: ${lat}`).toBeLessThan(0)
      }
    }
  })

  it('todas las coordenadas caen en la zona del sismo (Junin central)', () => {
    for (const feature of DISTRITOS_GEOJSON.features) {
      if (!feature.geometry) continue

      for (const [lon, lat] of extraerCoordenadas(feature.geometry)) {
        expect(lat).toBeGreaterThan(-12.6)
        expect(lat).toBeLessThan(-11.8)
        expect(lon).toBeGreaterThan(-75.8)
        expect(lon).toBeLessThan(-74.9)
      }
    }
  })

  it('conserva el relation id de OSM verificado para cada distrito', () => {
    for (const [nombre, osmId] of Object.entries(OSM_RELATION_IDS)) {
      expect(buscarDistritoGeo(nombre)?.properties.osmId).toBe(osmId)
    }
  })
})

describe('distritos.geo.json — invariante de disponibilidad', () => {
  // La regla del proyecto es no inventar geometrias: si un distrito no tiene dato,
  // se marca disponible=false y geometry queda en null. Nunca un poligono aproximado.
  it('disponible=false implica geometry null, y viceversa', () => {
    for (const feature of DISTRITOS_GEOJSON.features) {
      if (feature.properties.disponible) {
        expect(feature.geometry, `"${feature.properties.nombre}" dice disponible pero no tiene geometria`).not.toBeNull()
      } else {
        expect(feature.geometry, `"${feature.properties.nombre}" no esta disponible pero trae geometria inventada`).toBeNull()
      }
    }
  })

  it('un distrito no disponible declara su fuente y tipo como no-disponible', () => {
    const noDisponibles = DISTRITOS_GEOJSON.features.filter((f) => !f.properties.disponible)

    for (const feature of noDisponibles) {
      expect(feature.properties.tipoGeometria).toBe('no-disponible')
      expect(feature.properties.fuenteGeometria).toBe('no-disponible')
    }
  })
})

describe('buscarDistritoGeo', () => {
  it('encuentra un distrito por nombre exacto', () => {
    const ahuac: FeatureDistrito | undefined = buscarDistritoGeo('Ahuac')

    expect(ahuac?.properties.provincia).toBe('Chupaca')
    expect(ahuac?.properties.decreto).toBe('DS-111-2026-PCM')
  })

  it('devuelve undefined si el distrito no existe', () => {
    expect(buscarDistritoGeo('Miraflores')).toBeUndefined()
  })

  it('no hace match parcial ni ignora mayusculas', () => {
    expect(buscarDistritoGeo('ahuac')).toBeUndefined()
    expect(buscarDistritoGeo('Chongos')).toBeUndefined()
  })
})
