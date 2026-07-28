// Datos VERIFICADOS del sismo de Chupaca (Junin, Peru) del 2026-07-18.
//
// IMPORTANTE — DOS SOLUCIONES DEL MISMO IGP, NO es un error de datos:
// El IGP publico una solucion PRELIMINAR automatica (API ArcGIS, capa SismosReportados)
// minutos despues del sismo: M5.1, 24 km, "IV-V Chupaca". Esa es la que replico la prensa.
// Semanas despues publico su informe TECNICO FINAL (Tavera, Nina Figueroa, Mamani —
// https://repositorio.igp.gob.pe/items/1a3a7a85-2ffe-4699-b61d-39f061fecb0c), que revisa
// el evento a M5.4, 9.5 km, intensidad maxima VI. INDECI adopto la version revisada desde
// su Reporte N.24 (23/07). Este archivo exporta AMBAS, cada una con su campo `revision`
// y su `fuente`, para que ningun consumidor las confunda ni las mezcle sin etiquetar.
//
// CONSECUENCIA PARA EL MAPA (no "arreglar" esto, es el comportamiento correcto):
// la API ArcGIS del IGP en vivo seguira devolviendo, para siempre, soluciones PRELIMINARES
// de las replicas de SECUENCIA_SISMICA (nunca seran revisadas una a una como el evento
// principal). Por eso el mapa mostrara el evento principal con magnitud revisada (5.4) y
// las replicas con magnitudes preliminares de la misma API: son ESTADOS DE REVISION
// distintos, no un bug de consistencia. La UI debe etiquetarlos, no igualarlos.

/** Unidad en la que se declara una cifra de victimas. Nunca implicita. */
export type UnidadVictimas = 'personas' | 'familias'

/** Precision declarada de una cifra: exacta, piso conocido (">X") o aproximada ("~X"). */
export type PrecisionCifra = 'exacto' | 'minimo' | 'aproximado'

export interface CifraVictimas {
  cantidad: number
  unidad: UnidadVictimas
  precision: PrecisionCifra
  /** Fecha/hora del corte oficial del reporte. Sin esto la cifra es informacion defectuosa:
   * los damnificados pasaron de 300 (19/07) a 2764 (27/07) en menos de dos semanas. */
  fechaCorte: Date
  /** Reporte oficial de origen, ej. "COEN-INDECI Reporte N.° 36". */
  reporte: string
  /** Texto original de la fuente, para trazabilidad. */
  descripcion: string
}

/** Estado de revision de un dato sismologico del IGP. */
export const REVISIONES_SISMO = ['preliminar', 'revisada'] as const
export type RevisionSismo = (typeof REVISIONES_SISMO)[number]

export interface SismoReportado {
  /** Fecha local en formato ISO (YYYY-MM-DD). */
  fecha: string
  /** Hora local en formato HH:MM:SS. */
  horaLocal: string
  latitud: number
  longitud: number
  profundidadKm: number
  magnitud: number
  intensidad: string
  referencia: string
  /** Falla causante. Ver comentario en cada constante: la atribucion cambio entre
   * la version preliminar y la revisada. */
  fallaCausante: string
  /** Preliminar (automatica, minutos despues) o revisada (informe tecnico final). */
  revision: RevisionSismo
  /** URL o identificador de la fuente primaria de ESTOS valores especificos. */
  fuente: string
}

/** Los dos decretos supremos que declararon emergencia en la zona. */
export const DECRETOS_EMERGENCIA = ['DS-106-2026-PCM', 'DS-111-2026-PCM'] as const
export type DecretoEmergencia = (typeof DECRETOS_EMERGENCIA)[number]

export interface DistritoEmergencia {
  nombre: string
  provincia: string
  departamento: 'Junín'
  decreto: DecretoEmergencia
}

/**
 * Sismo principal — VERSION REVISADA (autoritativa). Informe tecnico final del IGP
 * (Tavera, Nina Figueroa, Mamani; julio 2026), adoptado por INDECI desde su Reporte N.24
 * (23/07/2026). El informe da la referencia textual "14 km al S-SO de Chupaca" pero NO
 * publica coordenadas numericas propias distintas: por eso se conservan -12.12/-75.28 de
 * la API del IGP en vez de derivar unas nuevas por trigonometria (eso seria inventar un dato).
 * INGEMMET (inspeccion de campo 24/07) confirma sismo cortical del sistema Altos del
 * Mantaro, no del Huaytapallana que Tavera menciono a medios el 19/07.
 */
export const SISMO_PRINCIPAL: SismoReportado = {
  fecha: '2026-07-18',
  horaLocal: '21:24:34',
  latitud: -12.12,
  longitud: -75.28,
  profundidadKm: 9.5,
  magnitud: 5.4,
  intensidad: 'VI Chupaca, Chongos Bajo y Ahuac',
  referencia: '14 km al S-SO de la ciudad de Chupaca, Chupaca - Junín',
  fallaCausante: 'Sistema de Fallas Activas Altos del Mantaro',
  revision: 'revisada',
  fuente: 'https://repositorio.igp.gob.pe/items/1a3a7a85-2ffe-4699-b61d-39f061fecb0c',
}

/**
 * Sismo principal — SOLUCION PRELIMINAR. Es la que expuso (y sigue exponiendo) la API
 * ArcGIS del IGP (capa SismosReportados) minutos despues del evento, y la que replico
 * toda la prensa. Se conserva (no se borra) porque explica por que otras fuentes en vivo
 * -incluida la propia API que alimenta SECUENCIA_SISMICA- muestran numeros distintos a
 * SISMO_PRINCIPAL.
 */
export const SISMO_PRINCIPAL_PRELIMINAR: SismoReportado = {
  fecha: '2026-07-18',
  horaLocal: '21:24:34',
  latitud: -12.12,
  longitud: -75.28,
  profundidadKm: 24,
  magnitud: 5.1,
  intensidad: 'IV-V Chupaca',
  referencia: '7 km al S de Chupaca, Chupaca - Junín',
  fallaCausante: 'Los Altos del Mantaro',
  revision: 'preliminar',
  fuente:
    'https://ide.igp.gob.pe/arcgis/rest/services/monitoreocensis/SismosReportados/MapServer/0/query',
}

/** Un evento de la secuencia sismica en la zona de Chupaca (sigue activa al 2026-07-27). */
export interface EventoSecuencia {
  fecha: string
  cantidadEventos: number
  magnitudMaxima: number
}

/**
 * 11 eventos reportados por la API del IGP (capa SismosReportados, solo sismos sentidos)
 * en la zona de Chupaca. La prensa reporta 26 replicas del catalogo instrumental completo:
 * son metricas distintas, no una contradiccion (ver gotcha #5 de la API).
 * Las replicas son mas someras (9-12 km) que el evento principal.
 * Estos valores son y seguiran siendo PRELIMINARES: el IGP no emite informe tecnico
 * individual por cada replica como hizo con el evento principal.
 */
export const SECUENCIA_SISMICA: readonly EventoSecuencia[] = [
  { fecha: '2026-07-18', cantidadEventos: 2, magnitudMaxima: 5.1 },
  { fecha: '2026-07-20', cantidadEventos: 3, magnitudMaxima: 3.4 },
  { fecha: '2026-07-21', cantidadEventos: 2, magnitudMaxima: 3.5 },
  { fecha: '2026-07-22', cantidadEventos: 2, magnitudMaxima: 3.6 },
  { fecha: '2026-07-23', cantidadEventos: 1, magnitudMaxima: 3.5 },
  { fecha: '2026-07-27', cantidadEventos: 1, magnitudMaxima: 3.5 },
]

/** Corte oficial del reporte de victimas usado en VICTIMAS. */
const CORTE_REPORTE_36 = new Date('2026-07-27T20:00:00-05:00')
const REPORTE_36 = 'COEN-INDECI Reporte Complementario N.° 9725 (Reporte N.° 36)'

/**
 * Cifras oficiales de victimas — COEN-INDECI Reporte N.° 36, corte 2026-07-27 20:00.
 * El tipo CifraVictimas obliga a declarar unidad + fechaCorte + reporte: las cifras de
 * este evento subieron de ~300 familias (19/07, primer reporte) a 2764 personas (27/07),
 * y el EDAN seguia abierto a la fecha de este corte. Una cifra sin fecha de corte es
 * informacion defectuosa.
 */
export const VICTIMAS = {
  fallecidos: {
    cantidad: 5,
    unidad: 'personas',
    precision: 'exacto',
    fechaCorte: CORTE_REPORTE_36,
    reporte: REPORTE_36,
    descripcion: '5 fallecidos, registro nominal (corrige la cifra inicial de 6)',
  },
  heridos: {
    cantidad: 71,
    unidad: 'personas',
    precision: 'exacto',
    fechaCorte: CORTE_REPORTE_36,
    reporte: REPORTE_36,
    descripcion: '71 heridos (2 hospitalizados); la prensa reporto inicialmente "mas de 60"',
  },
  damnificados: {
    cantidad: 2764,
    unidad: 'personas',
    precision: 'exacto',
    fechaCorte: CORTE_REPORTE_36,
    reporte: REPORTE_36,
    // El primer reporte (19/07) hablaba de ~300 familias; el EDAN se mantuvo abierto y la
    // cifra crecio a 2764 personas para el 27/07. NUNCA usar "300 familias" como cifra vigente.
    descripcion: '2764 damnificados; primer reporte (19/07) fue ~300 familias, EDAN aun abierto',
  },
} as const satisfies Record<string, CifraVictimas>

/** Instituciones educativas con danos estructurales, jurisdiccion UGEL Chupaca. */
export const INSTITUCIONES_EDUCATIVAS_DANADAS = 10

/** Los 7 distritos declarados en emergencia, todos en el departamento de Junin. */
export const DISTRITOS_EMERGENCIA: readonly DistritoEmergencia[] = [
  { nombre: 'Chongos Bajo', provincia: 'Chupaca', departamento: 'Junín', decreto: 'DS-106-2026-PCM' },
  { nombre: 'San Juan de Iscos', provincia: 'Chupaca', departamento: 'Junín', decreto: 'DS-106-2026-PCM' },
  { nombre: 'Chupuro', provincia: 'Huancayo', departamento: 'Junín', decreto: 'DS-106-2026-PCM' },
  { nombre: 'Viques', provincia: 'Huancayo', departamento: 'Junín', decreto: 'DS-106-2026-PCM' },
  { nombre: 'Huacrapuquio', provincia: 'Huancayo', departamento: 'Junín', decreto: 'DS-106-2026-PCM' },
  { nombre: 'Ahuac', provincia: 'Chupaca', departamento: 'Junín', decreto: 'DS-111-2026-PCM' },
  { nombre: 'Huayucachi', provincia: 'Huancayo', departamento: 'Junín', decreto: 'DS-111-2026-PCM' },
]
