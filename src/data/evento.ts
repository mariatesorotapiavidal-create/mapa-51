// Datos VERIFICADOS del sismo de Chupaca (Junin, Peru) del 2026-07-18.
//
// IMPORTANTE — DOS SOLUCIONES DEL MISMO IGP, NO es un error de datos:
// El IGP publico una solucion PRELIMINAR automatica (API ArcGIS, capa SismosReportados)
// minutos despues del sismo: M5.1, 24 km, "IV-V Chupaca". Esa es la que replico la prensa.
// Semanas despues publico su informe TECNICO FINAL (Tavera, Nina Figueroa, Mamani —
// https://repositorio.igp.gob.pe/items/1a3a7a85-2ffe-4699-b61d-39f061fecb0c), que revisa
// el evento a M5.4, 9.5 km, intensidad maxima VI, CON SUS PROPIAS COORDENADAS
// (-12.18 / -75.31, cuadro "2.1.- Parametros hipocentrales"). INDECI adopto la version
// revisada desde su Reporte N.24 (23/07). Este archivo exporta AMBAS, cada una con su
// `revision` y su `procedencia` campo por campo, para que ningun consumidor las mezcle.
//
// CONSECUENCIA PARA EL MAPA (no "arreglar" esto, es el comportamiento correcto):
// la API ArcGIS del IGP en vivo seguira devolviendo, para siempre, soluciones PRELIMINARES
// de las replicas de SECUENCIA_SISMICA (nunca seran revisadas una a una como el evento
// principal). Por eso el mapa mostrara el evento principal con magnitud revisada (5.4) y
// las replicas con magnitudes preliminares de la misma API: son ESTADOS DE REVISION
// distintos, no un bug de consistencia. La UI debe etiquetarlos, no igualarlos.

/** Fuente primaria de la solucion REVISADA (informe tecnico final del IGP). */
const FUENTE_INFORME = 'https://repositorio.igp.gob.pe/items/1a3a7a85-2ffe-4699-b61d-39f061fecb0c'

/** Fuente primaria de las soluciones PRELIMINARES (API ArcGIS del IGP, en vivo). */
const FUENTE_API_IGP =
  'https://ide.igp.gob.pe/arcgis/rest/services/monitoreocensis/SismosReportados/MapServer/0/query'

/**
 * Fecha de un instante en hora peruana (America/Lima, UTC-5), en formato YYYY-MM-DD.
 *
 * Existe porque `toISOString().slice(0,10)` formatea en UTC: sobre el corte oficial
 * 2026-07-27 20:00 peruano (= 2026-07-28T01:00Z) devuelve "2026-07-28", un dia MAS del
 * corte real, y lo hace con CUALQUIER corte posterior a las 19:00 hora peruana. Una cifra
 * pertenece a un dia concreto y no puede correrse: publicarla con otra fecha la falsea.
 */
export function fechaLocalPeruana(fecha: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fecha)
}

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
  /** La MISMA fecha de corte en hora peruana (YYYY-MM-DD), ya resuelta para la UI: asi
   * ningun consumidor tiene que saber que Peru es UTC-5 para no correr el dia. */
  fechaCorteLocal: string
  /** Reporte oficial de origen, ej. "COEN-INDECI Reporte N.° 36". */
  reporte: string
  /** Texto original de la fuente, para trazabilidad. */
  descripcion: string
}

/** Estado de revision de un dato sismologico del IGP. */
export const REVISIONES_SISMO = ['preliminar', 'revisada'] as const
export type RevisionSismo = (typeof REVISIONES_SISMO)[number]

/** Campos de SismoReportado que llevan un valor observado y por tanto exigen procedencia. */
export const CAMPOS_SISMO = [
  'fecha',
  'horaLocal',
  'latitud',
  'longitud',
  'profundidadKm',
  'magnitud',
  'intensidad',
  'referencia',
  'fallaCausante',
] as const
export type CampoSismo = (typeof CAMPOS_SISMO)[number]

/** De donde sale UN valor concreto. La procedencia es por campo, nunca por objeto. */
export interface OrigenDato {
  readonly fuente: string
  readonly revision: RevisionSismo
  readonly nota?: string
}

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
  /** Fuente dominante del objeto. Para saber de donde sale CADA valor, usar `procedencia`:
   * un solo `fuente` afirmaria que esa fuente publica todos los campos, y no siempre es asi. */
  fuente: string
  /** Procedencia declarada campo por campo. */
  procedencia: Readonly<Record<CampoSismo, OrigenDato>>
}

/** Procedencia uniforme para un sismo cuyos campos salen todos de la misma fuente. */
function procedenciaUniforme(
  fuente: string,
  revision: RevisionSismo,
): Readonly<Record<CampoSismo, OrigenDato>> {
  const entradas = CAMPOS_SISMO.map((campo) => [campo, { fuente, revision }] as const)
  return Object.fromEntries(entradas) as Readonly<Record<CampoSismo, OrigenDato>>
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
 * (23/07/2026). Verificado contra el texto del propio informe (HTTP 200), cuadro
 * "2.1.- Parametros hipocentrales", que publica TODOS estos valores incluidas las
 * coordenadas: Latitud Sur -12.18, Longitud Oeste -75.31, profundidad 9.5 km, M5.4,
 * epicentro a 14 km al S-SO de Chupaca, intensidad maxima VI (MM).
 *
 * ANTES este objeto mezclaba dos soluciones: tenia la referencia textual del informe
 * revisado ("14 km al S-SO") conviviendo con las coordenadas de la solucion PRELIMINAR
 * (-12.12 / -75.28, que corresponden a "7 km al S"). Se creia que el informe no publicaba
 * coordenadas propias; si las publica, y son estas.
 *
 * INGEMMET (inspeccion de campo 24/07) confirma sismo cortical del sistema Altos del
 * Mantaro, no del Huaytapallana que Tavera menciono a medios el 19/07.
 */
export const SISMO_PRINCIPAL: SismoReportado = {
  fecha: '2026-07-18',
  horaLocal: '21:24:34',
  latitud: -12.18,
  longitud: -75.31,
  profundidadKm: 9.5,
  magnitud: 5.4,
  intensidad: 'VI Chupaca, Chongos Bajo y Ahuac',
  referencia: '14 km al S-SO de la ciudad de Chupaca, Chupaca - Junín',
  fallaCausante: 'Sistema de Fallas Activas Altos del Mantaro',
  revision: 'revisada',
  fuente: FUENTE_INFORME,
  procedencia: {
    ...procedenciaUniforme(FUENTE_INFORME, 'revisada'),
    // El informe imprime "19h 24 min" como hora local, pero su propia hora universal
    // (02h 24min del 19/07) equivale a las 21:24 locales: es una errata del documento.
    // Ademas el informe no da segundos. La hora exacta solo la publica la API, asi que
    // este campo NO puede atribuirse al informe sin mentir sobre quien lo publica.
    horaLocal: {
      fuente: FUENTE_API_IGP,
      revision: 'preliminar',
      nota: 'El informe imprime "19h24" (errata: su hora UTC 02h24 del 19/07 = 21:24 local) y no da segundos.',
    },
  },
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
  fuente: FUENTE_API_IGP,
  procedencia: procedenciaUniforme(FUENTE_API_IGP, 'preliminar'),
}

/** Un evento de la secuencia sismica en la zona de Chupaca (sigue activa al corte). */
export interface EventoSecuencia {
  fecha: string
  cantidadEventos: number
  magnitudMaxima: number
}

/**
 * Corte del snapshot SECUENCIA_SISMICA: instante en que se verificaron estos conteos
 * contra la API del IGP. Un conteo estatico SIN fecha de corte es informacion defectuosa,
 * porque la secuencia sigue activa y el numero sube.
 */
export const SECUENCIA_SISMICA_CORTE = new Date('2026-07-27T23:15:00-05:00')

/**
 * SNAPSHOT, no verdad permanente. 12 eventos reportados por la API del IGP (capa
 * SismosReportados, solo sismos sentidos) en la zona de Chupaca al corte de arriba,
 * verificados uno a uno contra la API (`where=ref LIKE '%Chupaca%'`, returnCountOnly).
 *
 * Antes esta tabla declaraba 11 mientras la API que la propia app consulta ya devolvia 12:
 * faltaba el segundo evento del 27/07 (21:58:41, M3.4). Publicar un conteo estatico que
 * contradice a la fuente en vivo es desinformacion, por eso ahora lleva fecha de corte.
 * La fuente AUTORITATIVA del conteo es la API en vivo (ver useSismos): esta tabla es un
 * respaldo fechado para cuando la API no responde, y la UI debe mostrarla como tal.
 *
 * El informe tecnico del IGP cuenta 10 replicas en las primeras 72 horas del catalogo
 * instrumental (solo 4 perceptibles), y la prensa hablo de 26: son METRICAS DISTINTAS
 * (sentidos vs. instrumentales, ventanas de tiempo distintas), no una contradiccion.
 *
 * Estos valores son y seguiran siendo PRELIMINARES: el IGP no emite informe tecnico
 * individual por cada replica como hizo con el evento principal.
 */
export const SECUENCIA_SISMICA: readonly EventoSecuencia[] = [
  { fecha: '2026-07-18', cantidadEventos: 2, magnitudMaxima: 5.1 },
  { fecha: '2026-07-20', cantidadEventos: 3, magnitudMaxima: 3.4 },
  { fecha: '2026-07-21', cantidadEventos: 2, magnitudMaxima: 3.5 },
  { fecha: '2026-07-22', cantidadEventos: 2, magnitudMaxima: 3.6 },
  { fecha: '2026-07-23', cantidadEventos: 1, magnitudMaxima: 3.5 },
  { fecha: '2026-07-27', cantidadEventos: 2, magnitudMaxima: 3.5 },
]

/**
 * Rango REAL de profundidad de las replicas segun la API del IGP al mismo corte:
 * de 9 km a 18 km (la de 18 km es la del 18/07 21:41, M3.7).
 *
 * Sustituye a la afirmacion heredada "las replicas son mas someras (9-12 km) que el evento
 * principal", que es FALSA por partida doble: (1) el rango omitia la replica de 18 km;
 * (2) era cierta cuando el principal se creia de 24 km (solucion PRELIMINAR), pero con la
 * solucion REVISADA el principal esta a 9.5 km, asi que las replicas son iguales o MAS
 * PROFUNDAS. De ahi `masSomerasQuePrincipal: false`.
 *
 * Ojo al comparar: estas profundidades son PRELIMINARES y la del principal es REVISADA.
 * Son estados de revision distintos; el informe tecnico solo dice que las replicas se
 * distribuyen "paralelas a la traza de la falla Altos del Mantaro y en el entorno del
 * sismo principal", sin afirmar nada sobre profundidades relativas.
 */
export const PROFUNDIDAD_REPLICAS_KM = {
  minimaKm: 9,
  maximaKm: 18,
  masSomerasQuePrincipal: false,
  revision: 'preliminar',
  fechaCorte: SECUENCIA_SISMICA_CORTE,
  fuente: FUENTE_API_IGP,
} as const satisfies {
  minimaKm: number
  maximaKm: number
  masSomerasQuePrincipal: boolean
  revision: RevisionSismo
  fechaCorte: Date
  fuente: string
}

/** Corte oficial del reporte de victimas usado en VICTIMAS. */
const CORTE_REPORTE_36 = new Date('2026-07-27T20:00:00-05:00')
const CORTE_REPORTE_36_LOCAL = fechaLocalPeruana(CORTE_REPORTE_36)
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
    fechaCorteLocal: CORTE_REPORTE_36_LOCAL,
    reporte: REPORTE_36,
    descripcion: '5 fallecidos, registro nominal (corrige la cifra inicial de 6)',
  },
  heridos: {
    cantidad: 71,
    unidad: 'personas',
    precision: 'exacto',
    fechaCorte: CORTE_REPORTE_36,
    fechaCorteLocal: CORTE_REPORTE_36_LOCAL,
    reporte: REPORTE_36,
    descripcion: '71 heridos (2 hospitalizados); la prensa reporto inicialmente "mas de 60"',
  },
  damnificados: {
    cantidad: 2764,
    unidad: 'personas',
    precision: 'exacto',
    fechaCorte: CORTE_REPORTE_36,
    fechaCorteLocal: CORTE_REPORTE_36_LOCAL,
    reporte: REPORTE_36,
    // El primer reporte (19/07) hablaba de ~300 familias; el EDAN se mantuvo abierto y la
    // cifra crecio a 2764 personas para el 27/07. NUNCA usar "300 familias" como cifra vigente.
    descripcion: '2764 damnificados; primer reporte (19/07) fue ~300 familias, EDAN aun abierto',
  },
} as const satisfies Record<string, CifraVictimas>

// NOTA — por que ya NO existe INSTITUCIONES_EDUCATIVAS_DANADAS:
// se exportaba el numero 10 ("con danos estructurales, jurisdiccion UGEL Chupaca") sin
// fuente ni fecha de corte. Ninguna fuente consultada lo respalda: la Direccion Regional
// de Educacion de Junin reporta 22 instituciones AFECTADAS en Junin (provincias de Chupaca
// Y Huancayo), sin distinguir dano estructural, y otra nota del mismo diario dice "unos 20".
// Es decir: numero distinto, ambito distinto (Junin != UGEL Chupaca) y severidad distinta
// ("afectadas" != "danos estructurales"). No hay reporte COEN/INDECI con una cifra de IIEE.
// En un modulo cuyo propio tipo documenta que "una cifra sin fecha de corte es informacion
// defectuosa", un numero que ninguna fuente publica no se publica.

/** Si una localidad tiene victimas mortales confirmadas por fuente, o solo atribuidas. */
export type EstadoVictimasMortales = 'confirmadas' | 'no-verificada'

/** Localidad afectada por el sismo, con la procedencia de su ubicacion declarada. */
export interface LocalidadAfectada {
  nombre: string
  /** Tipo de unidad territorial, porque no todas las entradas son comparables. */
  tipo: 'centro poblado' | 'distrito'
  distrito: string
  provincia: string
  departamento: 'Junín'
  /** null cuando no se consiguio ninguna coordenada verificable. Un dato sin coordenada
   * es honesto; una coordenada inventada es una mentira en un mapa. */
  latitud: number | null
  longitud: number | null
  /** Obligatoria si hay coordenadas: de donde salen exactamente. */
  fuenteCoordenadas: string | null
  /** Obligatorio si NO hay coordenadas: por que no se consiguieron. */
  motivoSinCoordenadas: string | null
  /** Intensidad Mercalli evaluada por el IGP para esta localidad, si el informe la publica. */
  intensidadMercalli: string | null
  victimasMortales: EstadoVictimasMortales
  /** Cuantos fallecidos corresponden a esta localidad. SIEMPRE null: ninguna fuente
   * oficial publica el reparto geografico. Ver comentario de LOCALIDADES_AFECTADAS. */
  fallecidos: null
  fuente: string
  fechaCorte: Date
  nota: string
}

/**
 * Localidades afectadas nombradas por las fuentes. Existe porque el proyecto ignoraba por
 * completo a Pumpunya, que es el centro poblado mas golpeado del desastre.
 *
 * POR QUE NINGUNA DECLARA UN NUMERO DE FALLECIDOS (`fallecidos: null` en todas):
 * el Reporte N.36 del COEN-INDECI publica 5 fallecidos como TOTAL con registro nominal,
 * pero NO desglosa por localidad. Los desgloses que circularon en prensa ("5 en Pumpunya
 * y 1 en Huacrapuquio") suman 6, que es la cifra ANTERIOR a la correccion de INDECI, y por
 * tanto no cuadran con el total vigente. Se verificaron La Republica, Infobae, HyTimes y
 * El Buho: ninguna publica el reparto ("no especifica cuantos de los seis fallecimientos
 * ocurrieron en Pumpunya frente a otras zonas"). Repartir el total seria inventarlo.
 *
 * Las cifras de prensa sobre el total oscilan entre 5, 6 y 7 fallecidos segun el medio y
 * la fecha; la unica cifra que este modulo publica es la del reporte oficial (ver VICTIMAS).
 */
export const LOCALIDADES_AFECTADAS: readonly LocalidadAfectada[] = [
  {
    nombre: 'Pumpunya',
    tipo: 'centro poblado',
    distrito: 'Chongos Bajo',
    provincia: 'Chupaca',
    departamento: 'Junín',
    // Nodo OSM 8445290925 (place=hamlet), consultado en Nominatim.
    latitud: -12.1540111,
    longitud: -75.2620599,
    fuenteCoordenadas: 'https://www.openstreetmap.org/node/8445290925',
    motivoSinCoordenadas: null,
    // El informe tecnico del IGP lo lista explicitamente entre las localidades de
    // intensidad VI: "Chupaca, Chongos Bajo, Pumpunya y Ahuac (Intensidad VI-MM)".
    intensidadMercalli: 'VI',
    victimasMortales: 'confirmadas',
    fallecidos: null,
    fuente: FUENTE_INFORME,
    fechaCorte: CORTE_REPORTE_36,
    nota: 'Centro poblado mas golpeado del evento; el IGP le evalua intensidad VI (MM) y la prensa situa alli a las victimas mortales, sin publicar cuantas. La Republica lo ubico en el distrito de Chupuro (Huancayo), pero OSM, Infobae y HyTimes coinciden en Chongos Bajo (Chupaca), consistente con que las victimas sean de la provincia de Chupaca.',
  },
  {
    nombre: 'Huacrapuquio',
    tipo: 'distrito',
    distrito: 'Huacrapuquio',
    provincia: 'Huancayo',
    departamento: 'Junín',
    // Centroide del limite administrativo del DISTRITO en Nominatim, no de un anexo.
    latitud: -12.1731332,
    longitud: -75.2190151,
    fuenteCoordenadas: 'https://nominatim.openstreetmap.org/search?q=Huacrapuquio,+Junin,+Peru',
    motivoSinCoordenadas: null,
    intensidadMercalli: null,
    victimasMortales: 'no-verificada',
    fallecidos: null,
    fuente: 'DS-106-2026-PCM',
    fechaCorte: CORTE_REPORTE_36,
    nota: 'Distrito declarado en emergencia por el DS 106-2026-PCM, con viviendas colapsadas. NO se consiguio ninguna fuente que confirme fallecidos aqui: la atribucion de una victima a Huacrapuquio proviene de un desglose de prensa que suma 6, cifra ya corregida por INDECI a 5. La coordenada es el centroide del distrito, no un punto de dano.',
  },
]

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
