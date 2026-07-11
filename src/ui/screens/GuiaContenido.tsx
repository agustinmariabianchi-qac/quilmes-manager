// Contenido de la Guía del DT — parsea GUIA.md (importado como texto crudo) a JSX
// liviano, sin dependencias de markdown externas. Reutilizado por TitleScreen
// (sin partida cargada) y por la pantalla Guía del escritorio (con partida).

import type { ReactNode } from 'react';
import guiaRaw from '../../../GUIA.md?raw';

/** Convierte **negrita** y `código` inline dentro de una línea a JSX. */
function inline(texto: string, key: string): ReactNode[] {
  const partes = texto.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return partes.map((parte, i) => {
    if (parte.startsWith('**') && parte.endsWith('**')) {
      return <strong key={`${key}-${i}`}>{parte.slice(2, -2)}</strong>;
    }
    if (parte.startsWith('`') && parte.endsWith('`')) {
      return (
        <code key={`${key}-${i}`} style={{ color: 'var(--celeste)' }}>
          {parte.slice(1, -1)}
        </code>
      );
    }
    return parte;
  });
}

/** Parser mínimo: headers #/##/###, listas -, tablas | ... |, hr ---, párrafos. */
function parseGuia(md: string): ReactNode[] {
  const lineas = md.split('\n');
  const bloques: ReactNode[] = [];
  let listaActual: string[] = [];
  let tablaActual: string[] = [];
  let parrafoActual: string[] = [];

  const flushLista = (idx: number) => {
    if (listaActual.length === 0) return;
    bloques.push(
      <ul key={`ul-${idx}`} style={{ margin: '4px 0 12px', paddingLeft: 20, lineHeight: 1.6 }}>
        {listaActual.map((item, i) => (
          <li key={i}>{inline(item, `li-${idx}-${i}`)}</li>
        ))}
      </ul>,
    );
    listaActual = [];
  };

  const flushParrafo = (idx: number) => {
    if (parrafoActual.length === 0) return;
    bloques.push(
      <p key={`p-${idx}`} style={{ lineHeight: 1.7, margin: '0 0 14px' }}>
        {inline(parrafoActual.join(' '), `p-${idx}`)}
      </p>,
    );
    parrafoActual = [];
  };

  const flushTabla = (idx: number) => {
    if (tablaActual.length === 0) return;
    const filas = tablaActual.filter((f) => !/^\|?\s*-+/.test(f.replace(/\|/g, '').trim()));
    const celdas = filas.map((f) => f.split('|').map((c) => c.trim()).filter((c) => c.length > 0));
    const [header, ...resto] = celdas;
    bloques.push(
      <table key={`tbl-${idx}`} style={{ width: '100%', borderCollapse: 'collapse', margin: '4px 0 14px', fontSize: '0.9em' }}>
        <thead>
          <tr>
            {header.map((c, i) => (
              <th key={i} style={{ textAlign: 'left', color: 'var(--celeste)', borderBottom: '1px solid var(--gris-ventana)', padding: '4px 8px' }}>
                {inline(c, `th-${idx}-${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {resto.map((fila, i) => (
            <tr key={i}>
              {fila.map((c, j) => (
                <td key={j} style={{ padding: '4px 8px', borderBottom: '1px solid rgba(192,192,192,0.2)' }}>
                  {inline(c, `td-${idx}-${i}-${j}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>,
    );
    tablaActual = [];
  };

  lineas.forEach((linea, idx) => {
    const t = linea.trim();

    if (t.startsWith('|')) {
      flushParrafo(idx);
      flushLista(idx);
      tablaActual.push(t);
      return;
    }
    flushTabla(idx);

    if (t === '' ) {
      flushParrafo(idx);
      flushLista(idx);
      return;
    }
    if (t === '---') {
      flushParrafo(idx);
      flushLista(idx);
      bloques.push(<hr key={`hr-${idx}`} style={{ border: 'none', borderTop: '1px solid var(--gris-ventana)', margin: '18px 0' }} />);
      return;
    }
    if (t.startsWith('### ')) {
      flushParrafo(idx);
      flushLista(idx);
      bloques.push(<h3 key={`h3-${idx}`} style={{ color: 'var(--celeste)', margin: '18px 0 6px' }}>{inline(t.slice(4), `h3-${idx}`)}</h3>);
      return;
    }
    if (t.startsWith('## ')) {
      flushParrafo(idx);
      flushLista(idx);
      bloques.push(<h2 key={`h2-${idx}`} style={{ color: 'var(--celeste)', letterSpacing: 1, margin: '26px 0 8px', borderBottom: '1px solid var(--gris-ventana)', paddingBottom: 4 }}>{inline(t.slice(3), `h2-${idx}`)}</h2>);
      return;
    }
    if (t.startsWith('# ')) {
      flushParrafo(idx);
      flushLista(idx);
      bloques.push(<h1 key={`h1-${idx}`} style={{ letterSpacing: 2, margin: '0 0 16px' }}>{inline(t.slice(2), `h1-${idx}`)}</h1>);
      return;
    }
    if (t.startsWith('- ')) {
      flushParrafo(idx);
      listaActual.push(t.slice(2));
      return;
    }
    if (t.startsWith('*') && t.endsWith('*') && !t.startsWith('**')) {
      flushParrafo(idx);
      flushLista(idx);
      bloques.push(<p key={`i-${idx}`} style={{ fontStyle: 'italic', opacity: 0.7, fontSize: '0.85em' }}>{t.slice(1, -1)}</p>);
      return;
    }
    parrafoActual.push(t);
  });
  flushParrafo(lineas.length);
  flushLista(lineas.length);
  flushTabla(lineas.length);

  return bloques;
}

const CONTENIDO = parseGuia(guiaRaw);

export default function GuiaContenido() {
  return <div style={{ padding: '4px 4px 24px', maxWidth: 720 }}>{CONTENIDO}</div>;
}
