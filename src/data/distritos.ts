// Geometrias de los 7 distritos declarados en emergencia (sismo de Chupaca, 2026-07-18).
//
// METODO (verificado en vivo el 2026-07-28, no inventado):
// 1) Overpass API: `relation["name"="<Distrito>"]["boundary"="administrative"]` para
//    obtener el `relation id` exacto de OSM y confirmar admin_level=8 + pe:ubigeo.
// 2) Nominatim `lookup?osm_ids=R<id>&polygon_geojson=1` para bajar el poligono real
//    de ESE relation id ya confirmado (evita ambiguedad de nombre entre distritos
//    homonimos de otras regiones de Peru).
// User-Agent identificado y ~1 req/seg entre llamadas, segun politica de uso de Nominatim.
//
// CORRECCION A LA ADVERTENCIA ORIGINAL DEL PROYECTO:
// se asumia que Chupuro, Viques y Huacrapuquio NO tenian limite administrativo en OSM.
// Verificado en vivo: SI existen. Los 7 relations (ids 1948271-1948385, fuente OSM
// "www.minam.gob.pe") pertenecen a un import masivo y reciente de limites distritales
// de todo el Peru — no estaban documentados cuando se escribio la advertencia original.
// Por eso los 7 distritos tienen hoy poligono real (ninguno quedo como NO DISPONIBLE).
//
// Procedencia por distrito (los 7 son poligono, fuente overpass+nominatim):
//   - Chongos Bajo       -> relation 1948285 (Chupaca)
//   - San Juan de Iscos  -> relation 1948362 (Chupaca)
//   - Chupuro            -> relation 1948287 (Huancayo) [antes se creia NO DISPONIBLE]
//   - Viques             -> relation 1948385 (Huancayo) [antes se creia NO DISPONIBLE]
//   - Huacrapuquio       -> relation 1948299 (Huancayo) [antes se creia NO DISPONIBLE]
//   - Ahuac              -> relation 1948271 (Chupaca)
//   - Huayucachi         -> relation 1948310 (Huancayo)
import distritosGeoJsonRaw from './distritos.geo.json'
import type { DecretoEmergencia } from './evento'

/** De donde salio la geometria de un distrito. */
export type FuenteGeometria = 'overpass' | 'nominatim' | 'overpass+nominatim' | 'no-disponible'

/** Forma de la geometria disponible: poligono real, punto (centroide) o ninguna. */
export type TipoGeometria = 'poligono' | 'punto' | 'no-disponible'

/** Geometria minima GeoJSON que usamos: no dependemos de @types/geojson (no instalado). */
export interface GeoJsonPolygon {
  type: 'Polygon'
  coordinates: number[][][]
}

export interface GeoJsonMultiPolygon {
  type: 'MultiPolygon'
  coordinates: number[][][][]
}

export interface GeoJsonPoint {
  type: 'Point'
  coordinates: [number, number]
}

export type GeometriaDistrito = GeoJsonPolygon | GeoJsonMultiPolygon | GeoJsonPoint

export interface PropiedadesDistrito {
  nombre: string
  provincia: string
  departamento: 'Junín'
  decreto: DecretoEmergencia
  fuenteGeometria: FuenteGeometria
  tipoGeometria: TipoGeometria
  osmType: 'relation' | 'node' | 'way'
  osmId: number
  adminLevel: number
  /** Si es false, `geometry` es null: el distrito quedo sin dato (no se inventa). */
  disponible: boolean
}

export interface FeatureDistrito {
  type: 'Feature'
  properties: PropiedadesDistrito
  geometry: GeometriaDistrito | null
}

export interface DistritosFeatureCollection {
  type: 'FeatureCollection'
  features: FeatureDistrito[]
}

// El .json no tiene tipos propios (no usamos resolveJsonModule): se castea una sola vez,
// aqui, contra la forma que nosotros mismos escribimos en distritos.geo.json.
export const DISTRITOS_GEOJSON = distritosGeoJsonRaw as unknown as DistritosFeatureCollection

/** Busca la feature de un distrito por nombre exacto (o undefined si no esta). */
export function buscarDistritoGeo(nombre: string): FeatureDistrito | undefined {
  return DISTRITOS_GEOJSON.features.find((f) => f.properties.nombre === nombre)
}
