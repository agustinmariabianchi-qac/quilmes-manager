// Escudo del club (recreación vectorial del escudo real que pasó el usuario:
// campo blanco, banda diagonal ascendente navy con "QAC") con las estrellas
// del palmarés arriba: chicas por títulos locales, grandes por copas
// internacionales y una estrella "mundial" por cada Intercontinental. Las
// variantes (ver variantes.ts) no tocan el escudo en sí — se expresan con un
// filete exterior, el glow y los laureles.
//
// Las 3 estrellas históricas del club (títulos reales pre-juego) vienen de
// ESTRELLAS_HISTORICAS; las demás se suman al salir campeón en la partida.

import { elegirVariante, type PalmaresEscudo } from './variantes';

/** Títulos reales del club antes de empezar la partida (las 3 del escudo actual). */
export const ESTRELLAS_HISTORICAS = 3;

function Estrella({ size, color, glow }: { size: number; color: string; glow?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={glow ? { filter: `drop-shadow(0 0 3px ${glow})` } : undefined}
      aria-hidden="true"
    >
      <path
        d="M12 1.8 L14.9 8.6 L22.3 9.3 L16.7 14.2 L18.3 21.4 L12 17.6 L5.7 21.4 L7.3 14.2 L1.7 9.3 L9.1 8.6 Z"
        fill={color}
        stroke="rgba(0,0,0,0.35)"
        strokeWidth="1"
      />
    </svg>
  );
}

function Laurel({ lado, color }: { lado: 'izq' | 'der'; color: string }) {
  return (
    <svg
      width="22"
      height="72"
      viewBox="0 0 22 72"
      aria-hidden="true"
      style={lado === 'der' ? { transform: 'scaleX(-1)' } : undefined}
    >
      <path
        d="M18 4 Q4 20 6 40 Q8 58 18 68"
        fill="none"
        stroke={color}
        strokeWidth="2"
      />
      {[10, 20, 30, 40, 50, 58].map((y, i) => (
        <path
          key={y}
          d={`M${7 + (i % 2)} ${y} q -6 2 -6 8 q 7 -1 8 -6`}
          fill={color}
          opacity="0.9"
        />
      ))}
    </svg>
  );
}

export interface EscudoQuilmesProps {
  palmares: PalmaresEscudo;
  /** Ancho total en px del escudo (las estrellas escalan en proporción). */
  ancho?: number;
}

export default function EscudoQuilmes({ palmares, ancho = 92 }: EscudoQuilmesProps) {
  const variante = elegirVariante(palmares);
  const locales = ESTRELLAS_HISTORICAS + palmares.locales;

  // Estrellas: primero las grandes (mundiales y copas), después las chicas.
  const mundiales = Array.from({ length: palmares.mundiales });
  const internacionales = Array.from({ length: palmares.internacionales });
  const chicas = Array.from({ length: locales });

  return (
    <div className="escudo-bloque" title={`Escudo — variante "${variante.nombre}"`}>
      <div className="escudo-estrellas">
        {mundiales.map((_, i) => (
          <Estrella key={`m${i}`} size={20} color="#f5f0dc" glow="rgba(245, 240, 220, 0.9)" />
        ))}
        {internacionales.map((_, i) => (
          <Estrella key={`i${i}`} size={17} color="#e8c44a" glow="rgba(232, 196, 74, 0.7)" />
        ))}
        {chicas.map((_, i) => (
          <Estrella key={`c${i}`} size={10} color="#e8c44a" />
        ))}
      </div>
      <div className="escudo-fila">
        {variante.laureles && <Laurel lado="izq" color={variante.borde} />}
        <svg
          width={ancho}
          height={Math.round(ancho * 1.18)}
          viewBox="0 0 100 118"
          style={
            variante.brillo !== 'transparent'
              ? { filter: `drop-shadow(0 0 8px ${variante.brillo})` }
              : undefined
          }
        >
          <defs>
            <clipPath id="escudo-clip">
              <path d="M50 4 L94 14 V64 Q94 96 50 114 Q6 96 6 64 V14 Z" />
            </clipPath>
          </defs>
          {/* Filete exterior de la variante (invisible en la variante clásica) */}
          {variante.id !== 'clasico' && (
            <path
              d="M50 4 L94 14 V64 Q94 96 50 114 Q6 96 6 64 V14 Z"
              fill="none"
              stroke={variante.borde}
              strokeWidth="11"
            />
          )}
          {/* Cuerpo del escudo: campo blanco con borde navy (escudo real QAC) */}
          <path
            d="M50 4 L94 14 V64 Q94 96 50 114 Q6 96 6 64 V14 Z"
            fill="#ffffff"
            stroke="#1c2947"
            strokeWidth="7"
          />
          {/* Banda diagonal ascendente con el monograma */}
          <g clipPath="url(#escudo-clip)">
            <g transform="rotate(-25 50 58)">
              <rect x="-45" y="38" width="190" height="40" fill="#1c2947" />
              <text
                x="50"
                y="60"
                textAnchor="middle"
                dominantBaseline="middle"
                fontFamily="'Arial Black', 'Helvetica Neue', Arial, sans-serif"
                fontWeight="900"
                fontSize="27"
                fill="#ffffff"
                letterSpacing="2"
              >
                QAC
              </text>
            </g>
          </g>
        </svg>
        {variante.laureles && <Laurel lado="der" color={variante.borde} />}
      </div>
    </div>
  );
}
