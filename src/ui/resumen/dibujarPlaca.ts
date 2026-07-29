// Dibujo de la placa de fin de temporada sobre un canvas 2D.
//
// Se dibuja a mano (nada de librerías ni de capturar el DOM) por dos razones:
// el resultado es un PNG idéntico en todos los teléfonos, y el formato 4:5 de
// 1080×1350 es el que WhatsApp e Instagram muestran sin recortar.
//
// La estética es la misma del juego: ventana retro gris, fondo navy, acentos
// celestes y tipografía monoespaciada. El escudo se re-dibuja con los mismos
// paths que el componente React (ui/escudo/EscudoQuilmes.tsx).

import type { ResumenTemporada, TonoResumen } from '../../domain/types';
import { ESTRELLAS_HISTORICAS } from '../escudo/EscudoQuilmes';

export const ANCHO_PLACA = 1080;
export const ALTO_PLACA = 1350;

const FUENTE = '"Courier New", Courier, monospace';
const NAVY = '#0a2240';
const NAVY_OSCURO = '#05142a';
const CELESTE = '#6bb8e8';
const BLANCO = '#f2f2f2';
const GRIS_VENTANA = '#c0c0c0';
const ORO = '#e8c44a';

/** Color de acento según cómo terminó el año. */
function acentoDe(tono: TonoResumen): string {
  switch (tono) {
    case 'gloria': return ORO;
    case 'buena': return CELESTE;
    case 'neutral': return '#a9bdd4';
    case 'desastre': return '#e06a6a';
  }
}

function fuente(tam: number, negrita = false): string {
  return `${negrita ? 'bold ' : ''}${tam}px ${FUENTE}`;
}

/** Espaciado entre letras; el navegador que no lo soporte simplemente lo ignora. */
function espaciado(ctx: CanvasRenderingContext2D, px: number): void {
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${px}px`;
}

/** Parte un texto en líneas que entren en `ancho` con la fuente actual. */
function partirEnLineas(ctx: CanvasRenderingContext2D, texto: string, ancho: number): string[] {
  const palabras = texto.split(' ');
  const lineas: string[] = [];
  let actual = '';
  for (const palabra of palabras) {
    const tentativa = actual ? `${actual} ${palabra}` : palabra;
    if (ctx.measureText(tentativa).width > ancho && actual) {
      lineas.push(actual);
      actual = palabra;
    } else {
      actual = tentativa;
    }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

/** Achica la fuente hasta que el texto entre en `ancho`. */
function fuenteQueEntra(
  ctx: CanvasRenderingContext2D,
  texto: string,
  ancho: number,
  tamMax: number,
  tamMin: number,
): number {
  let tam = tamMax;
  while (tam > tamMin) {
    ctx.font = fuente(tam, true);
    if (ctx.measureText(texto).width <= ancho) break;
    tam -= 2;
  }
  return tam;
}

// ── Escudo y estrellas ───────────────────────────────────────────────────────

const PATH_ESCUDO = 'M50 4 L94 14 V64 Q94 96 50 114 Q6 96 6 64 V14 Z';

function dibujarEstrella(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radio: number,
  color: string,
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radio : radio * 0.45;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(ang) * r;
    const y = cy + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

/** Escudo QAC centrado en `cx`, con la punta inferior en `y + alto`. */
function dibujarEscudo(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  ancho: number,
): void {
  const escala = ancho / 100;
  ctx.save();
  ctx.translate(cx - ancho / 2, y);
  ctx.scale(escala, escala);

  const escudo = new Path2D(PATH_ESCUDO);
  ctx.fillStyle = '#ffffff';
  ctx.fill(escudo);

  // Banda diagonal ascendente con el monograma, recortada al contorno.
  ctx.save();
  ctx.clip(escudo);
  ctx.translate(50, 58);
  ctx.rotate((-25 * Math.PI) / 180);
  ctx.translate(-50, -58);
  ctx.fillStyle = '#1c2947';
  ctx.fillRect(-45, 38, 190, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 27px ${FUENTE}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('QAC', 50, 59);
  ctx.restore();

  ctx.strokeStyle = '#1c2947';
  ctx.lineWidth = 7;
  ctx.stroke(escudo);
  ctx.restore();
}

/** Fila de estrellas del palmarés, centrada sobre el escudo. */
function dibujarEstrellas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  palmares: ResumenTemporada['palmares'],
): void {
  const items: { radio: number; color: string }[] = [
    ...Array.from({ length: palmares.mundiales }, () => ({ radio: 15, color: '#f5f0dc' })),
    ...Array.from({ length: palmares.internacionales }, () => ({ radio: 13, color: ORO })),
    ...Array.from({ length: ESTRELLAS_HISTORICAS + palmares.locales }, () => ({
      radio: 8,
      color: ORO,
    })),
  ];
  const sep = 10;
  const total = items.reduce((acc, it) => acc + it.radio * 2, 0) + sep * (items.length - 1);
  let x = cx - total / 2;
  for (const it of items) {
    dibujarEstrella(ctx, x + it.radio, y, it.radio, it.color);
    x += it.radio * 2 + sep;
  }
}

// ── Bloques de la placa ──────────────────────────────────────────────────────

/** Caja de una estadística del récord (PJ, G, E, P…). */
function dibujarCelda(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ancho: number,
  alto: number,
  etiqueta: string,
  valor: string,
  color: string,
): void {
  ctx.fillStyle = 'rgba(107, 184, 232, 0.08)';
  ctx.fillRect(x, y, ancho, alto);
  ctx.strokeStyle = 'rgba(107, 184, 232, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, ancho, alto);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  espaciado(ctx, 2);
  ctx.font = fuente(20, true);
  ctx.fillStyle = 'rgba(242, 242, 242, 0.6)';
  ctx.fillText(etiqueta, x + ancho / 2, y + 30);
  espaciado(ctx, 0);
  ctx.font = fuente(44, true);
  ctx.fillStyle = color;
  ctx.fillText(valor, x + ancho / 2, y + alto - 16);
}

const PADDING_PANEL = 20;

/** Alto que ocuparía el panel de una frase con la tipografía `tam`. */
function altoPanelFrase(
  ctx: CanvasRenderingContext2D,
  frase: string,
  ancho: number,
  tam: number,
): number {
  ctx.font = fuente(tam);
  const lineas = partirEnLineas(ctx, frase, ancho - PADDING_PANEL * 2 - 10);
  return 34 + lineas.length * (tam + 8) + PADDING_PANEL;
}

/** Panel de una de las dos oraciones (vestuario / AFA). Devuelve el alto usado. */
function dibujarPanelFrase(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ancho: number,
  titulo: string,
  frase: string,
  color: string,
  tam: number,
): number {
  const padding = PADDING_PANEL;
  ctx.font = fuente(tam);
  const lineas = partirEnLineas(ctx, frase, ancho - padding * 2 - 10);
  const alto = 34 + lineas.length * (tam + 8) + padding;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fillRect(x, y, ancho, alto);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 6, alto);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  espaciado(ctx, 3);
  ctx.font = fuente(19, true);
  ctx.fillStyle = color;
  ctx.fillText(titulo, x + padding, y + 30);
  espaciado(ctx, 0);

  ctx.font = fuente(tam);
  ctx.fillStyle = BLANCO;
  lineas.forEach((linea, i) => {
    ctx.fillText(linea, x + padding, y + 40 + tam + i * (tam + 8));
  });
  return alto;
}

// ── Placa completa ───────────────────────────────────────────────────────────

/**
 * Pinta la placa entera. El canvas debe medir ANCHO_PLACA × ALTO_PLACA
 * (o tener el contexto escalado a esa medida).
 */
export function dibujarPlacaResumen(
  ctx: CanvasRenderingContext2D,
  r: ResumenTemporada,
  version: string,
): void {
  const acento = acentoDe(r.tono);
  const M = 32; // margen exterior
  const anchoUtil = ANCHO_PLACA - M * 2;

  // ── Fondo ────────────────────────────────────────────────────────────────
  const grad = ctx.createLinearGradient(0, 0, 0, ALTO_PLACA);
  grad.addColorStop(0, NAVY);
  grad.addColorStop(1, NAVY_OSCURO);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, ANCHO_PLACA, ALTO_PLACA);

  // Rayas diagonales tenues (la banda del escudo, repetida de fondo)
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.strokeStyle = CELESTE;
  ctx.lineWidth = 26;
  for (let i = -ALTO_PLACA; i < ANCHO_PLACA + ALTO_PLACA; i += 90) {
    ctx.beginPath();
    ctx.moveTo(i, ALTO_PLACA);
    ctx.lineTo(i + ALTO_PLACA, 0);
    ctx.stroke();
  }
  ctx.restore();

  // ── Ventana retro: marco + barra de título ───────────────────────────────
  ctx.strokeStyle = GRIS_VENTANA;
  ctx.lineWidth = 4;
  ctx.strokeRect(M, M, anchoUtil, ALTO_PLACA - M * 2);

  const barraAlto = 58;
  ctx.fillStyle = GRIS_VENTANA;
  ctx.fillRect(M, M, anchoUtil, barraAlto);
  ctx.fillStyle = '#000';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  espaciado(ctx, 4);
  ctx.font = fuente(26, true);
  ctx.fillText('QUILMES MANAGER', M + 22, M + barraAlto / 2 + 1);
  ctx.textAlign = 'right';
  ctx.fillText(`TEMPORADA ${r.temporada}`, ANCHO_PLACA - M - 22, M + barraAlto / 2 + 1);
  espaciado(ctx, 0);

  const cx = ANCHO_PLACA / 2;
  let y = M + barraAlto;

  // ── Escudo con las estrellas del palmarés ────────────────────────────────
  y += 44;
  dibujarEstrellas(ctx, cx, y, r.palmares);
  y += 24;
  const anchoEscudo = 142;
  dibujarEscudo(ctx, cx, y, anchoEscudo);
  y += Math.round(anchoEscudo * 1.18) + 26;

  // ── Veredicto: el titular de la placa ────────────────────────────────────
  const tamVeredicto = fuenteQueEntra(ctx, r.veredicto, anchoUtil - 60, 92, 46);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = fuente(tamVeredicto, true);
  ctx.fillStyle = acento;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 4;
  y += tamVeredicto;
  ctx.fillText(r.veredicto, cx, y);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.shadowColor = 'transparent';

  // ── Categoría y posición final ───────────────────────────────────────────
  y += 42;
  espaciado(ctx, 2);
  ctx.font = fuente(26);
  ctx.fillStyle = BLANCO;
  const sub = r.posicion
    ? `${r.categoria.toUpperCase()} · ${r.posicion}° ${r.contextoPosicion.toUpperCase()}`
    : r.categoria.toUpperCase();
  ctx.fillText(sub, cx, y);
  espaciado(ctx, 0);

  // ── Récord de la temporada ───────────────────────────────────────────────
  y += 30;
  const celdas: [string, string][] = [
    ['PJ', String(r.pj)],
    ['G', String(r.pg)],
    ['E', String(r.pe)],
    ['P', String(r.pp)],
    ['GF', String(r.gf)],
    ['GC', String(r.gc)],
  ];
  const sepCelda = 12;
  const anchoCelda = (anchoUtil - 88 - sepCelda * (celdas.length - 1)) / celdas.length;
  const altoCelda = 96;
  celdas.forEach(([etiqueta, valor], i) => {
    dibujarCelda(
      ctx,
      M + 44 + i * (anchoCelda + sepCelda),
      y,
      anchoCelda,
      altoCelda,
      etiqueta,
      valor,
      etiqueta === 'G' ? '#7fd18a' : etiqueta === 'P' ? '#e06a6a' : BLANCO,
    );
  });
  y += altoCelda + 34;

  // ── Logros ───────────────────────────────────────────────────────────────
  ctx.textAlign = 'left';
  espaciado(ctx, 4);
  ctx.font = fuente(20, true);
  ctx.fillStyle = 'rgba(242, 242, 242, 0.55)';
  ctx.fillText('LO QUE DEJÓ EL AÑO', M + 44, y);
  espaciado(ctx, 0);
  y += 34;

  // Como máximo 4 filas contando al goleador: la placa tiene alto fijo y las
  // dos oraciones de abajo no se negocian (son lo que le da la gracia).
  const MAX_FILAS = 4;
  const filasLogro = r.logros.slice(0, r.goleador ? MAX_FILAS - 1 : MAX_FILAS);
  ctx.font = fuente(28, true);
  for (const logro of filasLogro) {
    ctx.fillStyle = acento;
    ctx.fillText('★', M + 44, y);
    ctx.fillStyle = BLANCO;
    const lineas = partirEnLineas(ctx, logro, anchoUtil - 130);
    ctx.fillText(lineas[0], M + 78, y);
    y += 40;
  }
  if (r.goleador) {
    ctx.fillStyle = acento;
    ctx.fillText('⚽', M + 44, y);
    ctx.fillStyle = BLANCO;
    ctx.fillText(`${r.goleador.nombre} — ${r.goleador.goles} goles`, M + 78, y);
    y += 40;
  }

  const pieY = ALTO_PLACA - M - 34;

  // ── Las dos oraciones que le dan la gracia ───────────────────────────────
  // Si las frases salieron largas, la tipografía baja hasta que los dos
  // paneles entren arriba del remate: nunca se recortan ni se pisan.
  y += 12;
  const anchoPanel = anchoUtil - 88;
  const espacioParaPaneles = pieY - 110 - y;
  let tamFrase = 28;
  for (const t of [28, 26, 24, 22]) {
    tamFrase = t;
    const alto =
      altoPanelFrase(ctx, r.fraseVestuario, anchoPanel, t) +
      16 +
      altoPanelFrase(ctx, r.fraseAfa, anchoPanel, t);
    if (alto <= espacioParaPaneles) break;
  }
  y += dibujarPanelFrase(
    ctx, M + 44, y, anchoPanel, 'EL VESTUARIO', r.fraseVestuario, CELESTE, tamFrase,
  );
  y += 16;
  dibujarPanelFrase(ctx, M + 44, y, anchoPanel, 'LA AFA', r.fraseAfa, ORO, tamFrase);

  // ── Remate + pie (anclados abajo) ────────────────────────────────────────
  ctx.textAlign = 'center';
  ctx.font = `italic ${fuente(27)}`;
  ctx.fillStyle = acento;
  const lineasRemate = partirEnLineas(ctx, r.remate, anchoUtil - 120);
  lineasRemate.forEach((linea, i) => {
    ctx.fillText(linea, cx, pieY - 72 - (lineasRemate.length - 1 - i) * 34);
  });

  espaciado(ctx, 3);
  ctx.font = fuente(19, true);
  ctx.fillStyle = 'rgba(242, 242, 242, 0.45)';
  ctx.fillText(`QUILMES-MANAGER.PAGES.DEV · v${version}`, cx, pieY);
  espaciado(ctx, 0);
}
