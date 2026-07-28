// Tipos del cliente de la API del IGP (servicio ArcGIS "SismosReportados").

/**
 * Forma cruda de un feature tal como lo devuelve el endpoint ArcGIS del IGP
 * (dentro de `attributes`). La API tiene registros sucios: casi todos los
 * campos pueden venir en null aunque el tipo declarado por ArcGIS sea numerico
 * o string. Por eso aca son explicitamente nullable.
 */
export interface RawIgpFeature {
  /**
   * Identificador unico de ArcGIS. En la practica siempre viene poblado
   * (es la clave primaria de la capa), pero se tipa nullable para no confiar
   * ciegamente en un tercero y forzar su validacion en normalize.ts.
   */
  objectid: number | null
  /** Epoch en MILISEGUNDOS, con granularidad de DIA (medianoche del evento). */
  fecha: number | null
  /** Hora local del evento como string "HH:MM:SS". Complementa a "fecha". */
  hora: string | null
  lat: number | null
  lon: number | null
  /** Profundidad del hipocentro en kilometros. */
  prof: number | null
  magnitud: number | null
  /** Referencia textual del epicentro, ej: "7 km al S de Chupaca, Chupaca - Junín". */
  ref: string | null
  /** Intensidad sentida, ej: "IV-V Chupaca". */
  int_: string | null
  /**
   * NO CONFIABLE: trae "OCEANO" y muchos null. Nunca filtrar ni normalizar
   * por este campo (ver gotcha documentado en client.ts).
   */
  departamento: string | null
}

/**
 * Sismo normalizado y validado, listo para consumir en la app. Todos los
 * campos obligatorios ya fueron validados como no-null en normalize.ts.
 */
export interface Sismo {
  id: number
  /** Instante real del evento, combinando "fecha" (dia) + "hora" (HH:MM:SS). */
  instante: Date
  lat: number
  lon: number
  profundidadKm: number
  magnitud: number
  referencia: string
  /** Intensidad sentida; puede no estar reportada. */
  intensidad: string | null
}
