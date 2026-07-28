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
  /**
   * Epoch en MILISEGUNDOS, con granularidad de DIA. Marca la medianoche del
   * dia del evento en hora PERUANA (UTC-5), o sea que en UTC cae a las
   * 05:00:00Z. Ejemplo real: 1785128400000 = 2026-07-27T05:00:00Z = dia 27/07.
   */
  fecha: number | null
  /** Hora local peruana del evento como string "HH:MM:SS". Complementa a "fecha". */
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
   * Poblado casi siempre (solo 2 null en 505 filas, medido el 2026-07-27),
   * pero inservible para acotar la zona: guarda "JUNÍN" en mayusculas y con
   * tilde, y el LIKE de ArcGIS no pliega acentos ni mayusculas, ademas de
   * mezclar no-departamentos ("OCEANO", "CHILE"). Aun acertando la grafia
   * abarca todo el departamento, no la zona. El filtro va por "ref" (ver los
   * gotchas medidos en client.ts).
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
