import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  PROFUNDIDAD_REPLICAS_KM,
  SECUENCIA_SISMICA,
  SISMO_PRINCIPAL,
  VICTIMAS,
} from './data/evento'
import {
  CIFRAS_VICTIMAS,
  ESTADO_CTA_REPORTE,
  ETIQUETA_CTA_REPORTE,
  REGLA_REPORTE_CIUDADANO,
  describirProfundidadReplicas,
  fechaDeCorte,
  fechaDeCorteSecuencia,
  formatearCifra,
  formatearFechaIso,
  formatearFechaPeru,
  totalEventosSecuencia,
  ultimaFechaSecuencia,
} from './App.logica'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('formatearFechaPeru', () => {
  it('publica el dia peruano, no el dia UTC, en un corte de la noche', () => {
    // REGRESION: el corte oficial del COEN es el 27/07/2026 a las 20:00 hora
    // peruana. Ese mismo instante en UTC ya es 28/07. Leerlo en UTC -que es lo
    // que hacia toISOString()- publicaba un dia MAS que el corte real.
    expect(formatearFechaPeru(new Date('2026-07-28T01:00:00.000Z'))).toBe('27/07/2026')
  })

  it('tampoco adelanta el dia cuando el instante UTC ya cambio de mes o de anio', () => {
    // 31/12/2026 21:00 en Peru == 01/01/2027 02:00 UTC.
    expect(formatearFechaPeru(new Date('2027-01-01T02:00:00.000Z'))).toBe('31/12/2026')
    // 31/07/2026 23:30 en Peru == 01/08/2026 04:30 UTC.
    expect(formatearFechaPeru(new Date('2026-08-01T04:30:00.000Z'))).toBe('31/07/2026')
  })

  it('no atrasa el dia en la madrugada peruana, donde UTC coincide con Peru', () => {
    // 27/07/2026 06:00 en Peru == 27/07/2026 11:00 UTC: mismo dia en ambas.
    expect(formatearFechaPeru(new Date('2026-07-27T11:00:00.000Z'))).toBe('27/07/2026')
  })

  it('rellena con cero los dias y meses de un digito', () => {
    expect(formatearFechaPeru(new Date('2026-03-05T15:00:00.000Z'))).toBe('05/03/2026')
  })

  it('da la MISMA fecha sin importar la zona horaria de la maquina que renderiza', () => {
    // La pagina se puede servir desde cualquier servidor. Si la funcion leyera
    // la hora local del proceso, el corte cambiaria de dia segun donde corra.
    const corte = new Date('2026-07-28T01:00:00.000Z')

    for (const zona of ['UTC', 'America/Lima', 'Pacific/Kiritimati', 'Pacific/Midway', 'Asia/Tokyo']) {
      vi.stubEnv('TZ', zona)
      expect(formatearFechaPeru(corte)).toBe('27/07/2026')
    }
  })
})

describe('formatearFechaIso', () => {
  it('da vuelta una fecha ISO local sin pasarla por Date', () => {
    // Pasarla por Date la interpretaria como medianoche UTC y en Peru (UTC-5)
    // se leeria como el dia anterior.
    expect(formatearFechaIso('2026-07-27')).toBe('27/07/2026')
    expect(formatearFechaIso('2026-01-01')).toBe('01/01/2026')
  })
})

describe('fechaDeCorte', () => {
  it('publica el corte del reporte del COEN en hora peruana', () => {
    expect(fechaDeCorte()).toBe(formatearFechaPeru(VICTIMAS.damnificados.fechaCorte))
    expect(fechaDeCorte()).toBe('27/07/2026')
  })
})

describe('ultimaFechaSecuencia', () => {
  it('devuelve el ultimo dia con actividad reportada por el IGP', () => {
    expect(ultimaFechaSecuencia()).toBe('2026-07-27')
  })
})

describe('describirProfundidadReplicas', () => {
  const principalKm = 9.5

  it('NO afirma que sean mas someras cuando el dato dice que no lo son', () => {
    // REGRESION: la pagina publicaba "las réplicas son más someras (9–12 km)".
    // Era cierto cuando el principal se creia de 24 km (solucion PRELIMINAR);
    // con la revisada esta a 9.5 km, asi que son iguales o MAS profundas.
    const texto = describirProfundidadReplicas(
      { minimaKm: 9, maximaKm: 18, masSomerasQuePrincipal: false },
      principalKm,
    )

    expect(texto).toContain('9 a 18 km')
    expect(texto).toMatch(/no son más someras/i)
    expect(texto).toContain('9.5 km')
  })

  it('SI lo afirma cuando el dato dice que lo son: el texto sale del dato', () => {
    // La afirmacion no esta escrita a mano en la frase: si el dato cambia, el
    // texto cambia con el. Asi no se vuelve a pudrir.
    const texto = describirProfundidadReplicas(
      { minimaKm: 4, maximaKm: 7, masSomerasQuePrincipal: true },
      principalKm,
    )

    expect(texto).toContain('4 a 7 km')
    expect(texto).toMatch(/son más someras/i)
    expect(texto).not.toMatch(/no son más someras/i)
  })

  it('describe el evento real con el dato vigente de evento.ts', () => {
    const texto = describirProfundidadReplicas(
      PROFUNDIDAD_REPLICAS_KM,
      SISMO_PRINCIPAL.profundidadKm,
    )

    expect(texto).toMatch(/no son más someras/i)
  })
})

describe('formatearCifra', () => {
  it('nunca deja un numero sin su unidad en ninguna cifra que se muestre', () => {
    for (const { valor } of CIFRAS_VICTIMAS) {
      expect(valor).toMatch(/\d+\s+(personas|familias)/)
    }
  })

  it('marca las cifras aproximadas con ~ y los pisos con "más de"', () => {
    const base = {
      fechaCorte: new Date('2026-07-27T20:00:00-05:00'),
      fechaCorteLocal: '2026-07-27',
      reporte: 'COEN-INDECI',
      descripcion: 'x',
    }
    expect(formatearCifra({ ...base, cantidad: 300, unidad: 'familias', precision: 'aproximado' }))
      .toBe('~300 familias')
    expect(formatearCifra({ ...base, cantidad: 60, unidad: 'personas', precision: 'minimo' }))
      .toBe('más de 60 personas')
    expect(formatearCifra({ ...base, cantidad: 5, unidad: 'personas', precision: 'exacto' }))
      .toBe('5 personas')
  })
})

describe('totalEventosSecuencia', () => {
  it('suma los eventos reportados por el IGP en la zona de Chupaca al corte', () => {
    // Eran 11 hasta que evento.ts corrigio el snapshot: faltaba el segundo
    // evento del 27/07. El numero sale de la tabla, no esta escrito a mano.
    expect(totalEventosSecuencia()).toBe(12)
    expect(totalEventosSecuencia()).toBe(
      SECUENCIA_SISMICA.reduce((total, dia) => total + dia.cantidadEventos, 0),
    )
  })
})

describe('fechaDeCorteSecuencia', () => {
  it('publica el corte del conteo en hora peruana', () => {
    // El corte del conteo (23:15) es distinto al de las cifras del COEN (20:00)
    // y, como el de victimas, en UTC ya seria el dia siguiente.
    expect(fechaDeCorteSecuencia()).toBe('27/07/2026')
  })
})

describe('REGLA_REPORTE_CIUDADANO', () => {
  it('nombra qué SÍ se documenta: infraestructura pública y privada', () => {
    expect(REGLA_REPORTE_CIUDADANO).toMatch(/infraestructura pública y privada/i)
  })

  it('dice explícitamente que NO se expone a las personas', () => {
    // Es la mitad protectora de la regla: fotografiar heridos o damnificados en
    // una emergencia los expone. Si esta parte se cae, el andamiaje pierde su
    // razon de existir antes que el boton.
    expect(REGLA_REPORTE_CIUDADANO).toMatch(/personas/i)
    expect(REGLA_REPORTE_CIUDADANO).toMatch(/evitamos exponer|no exponer|sin exponer/i)
  })

  it('es una frase en español, sin jerga y bien terminada', () => {
    expect(REGLA_REPORTE_CIUDADANO).toMatch(/^[A-ZÁÉÍÓÚÑ].*\.$/s)
  })
})

describe('ETIQUETA_CTA_REPORTE y ESTADO_CTA_REPORTE', () => {
  it('la etiqueta invita a reportar el estado de la zona, sin emoji dentro', () => {
    expect(ETIQUETA_CTA_REPORTE).toMatch(/reportar estado de zona/i)
    // El ícono es decorativo y va aparte (aria-hidden en la UI): la etiqueta
    // accesible no debe cargar el emoji.
    expect(ETIQUETA_CTA_REPORTE).not.toMatch(/\p{Emoji_Presentation}/u)
  })

  it('el estado avisa que la función todavía no está disponible', () => {
    expect(ESTADO_CTA_REPORTE).toMatch(/próximamente|pronto|disponible/i)
  })
})
