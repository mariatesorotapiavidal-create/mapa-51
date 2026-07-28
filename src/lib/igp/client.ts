// Cliente de la API del IGP (servicio ArcGIS "SismosReportados").
import { normalizeSismos } from './normalize'
import type { RawIgpFeature, Sismo } from './types'

const IGP_ENDPOINT =
  'https://ide.igp.gob.pe/arcgis/rest/services/monitoreocensis/SismosReportados/MapServer/0/query'

// Campos requeridos para normalizar (ver types.ts / normalize.ts).
const OUT_FIELDS = [
  'objectid',
  'fecha',
  'hora',
  'lat',
  'lon',
  'prof',
  'magnitud',
  'ref',
  'int_',
  'departamento',
].join(',')

// GOTCHA (verificado): el campo "departamento" trae "OCEANO" y muchos null,
// filtrar por el NO funciona (devuelve 0 resultados). El filtro real es por
// "ref", que contiene el nombre del lugar de referencia del epicentro.
const WHERE_CLAUSE = "ref LIKE '%Chupaca%'"

interface ArcGisFeature {
  attributes: RawIgpFeature
}

interface ArcGisQueryResponse {
  features: ArcGisFeature[]
}

function buildUrl(): string {
  const params = new URLSearchParams({
    where: WHERE_CLAUSE,
    outFields: OUT_FIELDS,
    orderByFields: 'fecha DESC',
    returnGeometry: 'false',
    f: 'json',
  })
  return `${IGP_ENDPOINT}?${params.toString()}`
}

/**
 * Consulta el endpoint de sismos reportados del IGP filtrando por la zona
 * de Chupaca (via "ref", nunca via "departamento") y devuelve Sismo[]
 * normalizado y ordenado por instante descendente.
 *
 * Lanza un Error si la respuesta HTTP no es exitosa.
 */
export async function fetchSismos(): Promise<Sismo[]> {
  const response = await fetch(buildUrl())

  if (!response.ok) {
    throw new Error(`fetchSismos: la API del IGP respondio con status ${response.status}`)
  }

  const data = (await response.json()) as ArcGisQueryResponse
  const rawFeatures = data.features.map((feature) => feature.attributes)

  return normalizeSismos(rawFeatures)
}
