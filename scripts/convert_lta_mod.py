#!/usr/bin/env python3
"""
convert_lta_mod.py — Convierte PlayerIDS LTA 26 V2.xlsx a JSON de planteles
para los 36 equipos de la Primera Nacional (B Nacional).

Reemplaza los planteles procedurales con jugadores reales del mod.
Quilmes: mantiene la estructura del archivo existente, reemplaza sólo jugadores.

Uso: python3 scripts/convert_lta_mod.py
"""
import json
import math
import os
import random
import re
import unicodedata

import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XLSX = os.path.join(ROOT, "LTA MOD 26 V2", "PlayerIDS LTA 26 V2.xlsx")
OUT_DIR = os.path.join(ROOT, "data", "teams", "primera-nacional")

# ── Transformación de escala FC26 → escala interna del juego ────────────────
LIFT_A = 0.83
LIFT_B = 18.0

def lift(fc26_ovr: int) -> int:
    return max(55, min(85, round(LIFT_A * fc26_ovr + LIFT_B)))

# ── Posiciones FC26 → GDD ────────────────────────────────────────────────────
POS_MAP = {
    "GK":  "ARQ",
    "CB":  "DEF", "RB": "DEF", "LB": "DEF", "RWB": "DEF", "LWB": "DEF",
    "CDM": "MED", "CM": "MED", "CAM": "MED", "RM": "MED", "LM": "MED",
    "ST":  "DEL", "CF": "DEL", "RW": "DEL", "LW": "DEL",
}

# ── Pesos de la media por posición (de proceduralGen.ts) ────────────────────
PESOS = {
    "ARQ": {"arquero": 0.55, "defensa": 0.20, "fisico": 0.15, "pase": 0.10},
    "DEF": {"defensa": 0.45, "fisico": 0.25, "pase": 0.20, "ataque": 0.10},
    "MED": {"pase": 0.35, "ataque": 0.25, "defensa": 0.20, "fisico": 0.20},
    "DEL": {"ataque": 0.45, "fisico": 0.25, "pase": 0.20, "defensa": 0.10},
}

# Medianas del perfil "nacional" (de fc26-calibration.json)
MEDIANAS = {
    "ARQ": {"ataque": 1, "defensa": 67.5, "pase": 64.7, "fisico": 63.5, "arquero": 66.5},
    "DEF": {"ataque": 51.6, "defensa": 66.9, "pase": 56.1, "fisico": 67.9, "arquero": 1},
    "MED": {"ataque": 63.4, "defensa": 57.7, "pase": 64.8, "fisico": 66.5, "arquero": 1},
    "DEL": {"ataque": 66.9, "defensa": 45.8, "pase": 57.9, "fisico": 67.2, "arquero": 1},
}

def calcular_media(pos: str, attrs: dict) -> float:
    return sum(attrs[k] * w for k, w in PESOS[pos].items())

def derivar_atributos(pos: str, game_ovr: int, player_id: str) -> dict:
    """Deriva atributos desde el overall del mod usando el perfil calibrado."""
    rng = random.Random(int(player_id) ^ 0xDEADBEEF)
    medianas = MEDIANAS[pos]
    pesos = PESOS[pos]

    # OVR de las medianas (para calcular el factor de escala)
    ovr_medianas = sum(medianas[k] * pesos.get(k, 0) for k in pesos)
    escala = game_ovr / ovr_medianas if ovr_medianas > 0 else 1.0

    # Generar atributos escalados + ruido suave
    attrs = {}
    for attr, med in medianas.items():
        if med <= 1:
            attrs[attr] = 1
        else:
            ruido = rng.gauss(0, 2.5)
            val = round(med * escala + ruido)
            attrs[attr] = max(30, min(95, val))

    # Ajuste fino: forzar que la media ponderada = game_ovr exacto
    actual = calcular_media(pos, attrs)
    delta = round(game_ovr - actual)
    if delta != 0:
        primario = max(pesos, key=pesos.get)
        attrs[primario] = max(30, min(95, attrs[primario] + delta))

    return attrs

def market_value(game_ovr: int) -> int:
    """Valor de mercado desde overall (en ARS virtuales)."""
    raw = 10 ** ((game_ovr + 8) / 14.5)
    return max(10_000, round(raw / 1000) * 1000)

def salary(game_ovr: int) -> int:
    return max(500, round(market_value(game_ovr) / 100))

def estimate_age(fc26_ovr: int, potential: int, contract_year: int, player_id: str) -> int:
    rng = random.Random(int(player_id) ^ 0xCAFEBABE)
    gap = potential - fc26_ovr
    if gap >= 10:
        base, spread = 18, 4
    elif gap >= 5:
        base, spread = 21, 5
    elif gap >= 2:
        base, spread = 24, 6
    else:
        base, spread = 27, 8
    age = base + round(rng.random() * spread)
    # Si el contrato vence en 2026, el jugador probablemente ya es mayor
    if contract_year <= 2026 and age < 24:
        age = 24 + round(rng.random() * 6)
    return max(17, min(40, age))

def slugify(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s

def player_name(row) -> str:
    commonname = row[3]
    if commonname:
        return commonname
    fn = row[1] or ""
    ln = row[2] or ""
    return f"{fn} {ln}".strip()

def contract_year(row) -> int:
    val = str(row[11] or "2027")
    try:
        return int(val)
    except ValueError:
        return 2027

# ── Metadata de equipos ──────────────────────────────────────────────────────
# Para equipos que ya existen: se lee el archivo y se extrae el metadata.
# Para equipos nuevos: se usa la tabla siguiente.

NUEVOS_EQUIPOS: dict[str, dict] = {
    "acassuso": {
        "nombre": "Club Atlético Acassuso",
        "nombreCorto": "Acassuso",
        "estadio": "Juan B. Justo",
        "colores": {"primario": "#004080", "secundario": "#ffffff"},
        "presupuesto": 180000, "reputacion": 38, "hinchada": 35,
    },
    "almagro": {
        "nombre": "Club Almagro",
        "nombreCorto": "Almagro",
        "apodo": "El Tricolor",
        "estadio": "Diego Vega",
        "colores": {"primario": "#003399", "secundario": "#cc0000"},
        "presupuesto": 280000, "reputacion": 48, "hinchada": 52,
    },
    "central-norte": {
        "nombre": "Atlético Central Norte",
        "nombreCorto": "Central Norte",
        "apodo": "El Cuervo",
        "estadio": "Padre Martearena",
        "colores": {"primario": "#cc0000", "secundario": "#000000"},
        "presupuesto": 170000, "reputacion": 38, "hinchada": 40,
    },
    "ciudad-bolivar": {
        "nombre": "Club Ciudad de Bolívar",
        "nombreCorto": "Ciudad Bolívar",
        "estadio": "Municipal de Bolívar",
        "colores": {"primario": "#0033a0", "secundario": "#ffffff"},
        "presupuesto": 140000, "reputacion": 33, "hinchada": 30,
    },
    "colegiales": {
        "nombre": "Club Atlético Colegiales",
        "nombreCorto": "Colegiales",
        "apodo": "El Porteño",
        "estadio": "Roberto Pando",
        "colores": {"primario": "#007700", "secundario": "#000000"},
        "presupuesto": 190000, "reputacion": 40, "hinchada": 38,
    },
    "colon": {
        "nombre": "Club Atlético Colón",
        "nombreCorto": "Colón",
        "apodo": "El Sabalero",
        "estadio": "Brigadier López",
        "colores": {"primario": "#ff6600", "secundario": "#000000"},
        "presupuesto": 500000, "reputacion": 60, "hinchada": 72,
    },
    "dep-maipu": {
        "nombre": "Deportivo Maipú",
        "nombreCorto": "Maipú",
        "apodo": "El Botellero",
        "estadio": "Estadio Mundialista",
        "colores": {"primario": "#ffffff", "secundario": "#0033a0"},
        "presupuesto": 190000, "reputacion": 40, "hinchada": 38,
    },
    "estudiantes-ba": {
        "nombre": "Estudiantes de Buenos Aires",
        "nombreCorto": "Estudiantes B.A.",
        "estadio": "José Amalfitani (local)",
        "colores": {"primario": "#cc0000", "secundario": "#ffffff"},
        "presupuesto": 190000, "reputacion": 40, "hinchada": 38,
    },
    "gimnasia-tiro": {
        "nombre": "Club Atlético Gimnasia y Tiro",
        "nombreCorto": "Gimnasia y Tiro",
        "estadio": "Estadio El Gigante del Norte",
        "colores": {"primario": "#007700", "secundario": "#ffffff"},
        "presupuesto": 170000, "reputacion": 36, "hinchada": 34,
    },
    "godoy-cruz": {
        "nombre": "Godoy Cruz Antonio Tomba",
        "nombreCorto": "Godoy Cruz",
        "apodo": "El Tomba",
        "estadio": "Feliciano Gambarte",
        "colores": {"primario": "#002060", "secundario": "#ffffff"},
        "presupuesto": 600000, "reputacion": 62, "hinchada": 68,
    },
    "midland": {
        "nombre": "Club Atlético Midland",
        "nombreCorto": "Midland",
        "apodo": "El Ferroviario",
        "estadio": "Estadio de Midland",
        "colores": {"primario": "#cc0000", "secundario": "#ffffff"},
        "presupuesto": 160000, "reputacion": 34, "hinchada": 32,
    },
    "patronato": {
        "nombre": "Club Atlético Patronato",
        "nombreCorto": "Patronato",
        "apodo": "El Patrón",
        "estadio": "Presbítero Grella",
        "colores": {"primario": "#0033a0", "secundario": "#ffffff"},
        "presupuesto": 380000, "reputacion": 56, "hinchada": 58,
    },
    "san-martin-t": {
        "nombre": "San Martín de Tucumán",
        "nombreCorto": "San Martín T.",
        "apodo": "El Santo",
        "estadio": "Estadio San Martín",
        "colores": {"primario": "#cc0000", "secundario": "#ffffff"},
        "presupuesto": 330000, "reputacion": 53, "hinchada": 58,
    },
    "san-miguel": {
        "nombre": "Club San Miguel",
        "nombreCorto": "San Miguel",
        "apodo": "El Verde",
        "estadio": "Estadio de San Miguel",
        "colores": {"primario": "#009900", "secundario": "#ffffff"},
        "presupuesto": 180000, "reputacion": 37, "hinchada": 35,
    },
}

# Mapeo LTA MOD team name → project ID
LTA_TO_ID: dict[str, str] = {
    "Acassuso":          "acassuso",
    "Agropecuario":      "agropecuario",
    "All Boys":          "all-boys",
    "Almagro":           "almagro",
    "Almirante Brown":   "almirante-brown",
    "Atl. Mitre":        "mitre-santiago",
    "Atlanta":           "atlanta",
    "Atletico Rafaela":  "atletico-rafaela",
    "Central Norte":     "central-norte",
    "Chacarita Jrs.":    "chacarita",
    "Chaco For Ever":    "chaco-for-ever",
    "Ciudad Bolivar":    "ciudad-bolivar",
    "Colegiales":        "colegiales",
    "Colón":             "colon",
    "Defensores B.":     "def-belgrano",
    "Dep. Madryn":       "dep-madryn",
    "Deportivo Maipú":   "dep-maipu",
    "Deportivo Morón":   "dep-moron",
    "Estudiantes B.A.":  "estudiantes-ba",
    "Ferro Carril Oeste": "ferro",
    "Gimnasia de J.":    "gimnasia-jujuy",
    "Gimnasia y Tiro":   "gimnasia-tiro",
    "Godoy Cruz":        "godoy-cruz",
    "Güemes":            "guemes",
    "Los Andes":         "los-andes",
    "Midland":           "midland",
    "Nueva Chicago":     "nueva-chicago",
    "Patronato":         "patronato",
    "Quilmes A.C.":      "quilmes",
    "Racing de Córdoba": "racing-cordoba",
    "San Martín":        "san-martin-sj",
    "San Martín T.":     "san-martin-t",
    "San Miguel":        "san-miguel",
    "San Telmo":         "san-telmo",
    "Temperley":         "temperley",
    "Tristán Suárez":    "tristan-suarez",
}

def leer_equipo_existente(team_id: str):
    path = os.path.join(OUT_DIR, f"{team_id}.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return None

def build_equipo_meta(team_id: str, lta_nombre: str) -> dict:
    """Devuelve el bloque 'equipo' (sin jugadores ni lista de IDs)."""
    existente = leer_equipo_existente(team_id)
    if existente:
        eq = existente["equipo"].copy()
        # Actualizar categoria; mantener el resto
        eq["categoriaActual"] = "primera-nacional-2026"
        eq["esControladoPorJugador"] = (team_id == "quilmes")
        return eq

    # Equipo nuevo
    meta = NUEVOS_EQUIPOS[team_id].copy()
    return {
        "id": team_id,
        "nombre": meta["nombre"],
        "nombreCorto": meta["nombreCorto"],
        **( {"apodo": meta["apodo"]} if "apodo" in meta else {} ),
        "estadio": meta["estadio"],
        "colores": meta["colores"],
        "jugadores": [],
        "presupuesto": meta["presupuesto"],
        "reputacion": meta["reputacion"],
        "hinchada": meta["hinchada"],
        "categoriaActual": "primera-nacional-2026",
        "esControladoPorJugador": False,
    }

def build_jugador(row, team_id: str, used_slugs: set) -> dict:
    pid = str(row[0])
    nombre = player_name(row)
    fc26_pos = str(row[4] or "CM")
    pos = POS_MAP.get(fc26_pos, "MED")
    fc26_ovr = int(row[12] or 60)
    potential = int(row[13] or fc26_ovr)
    dorsal = int(row[8]) if row[8] is not None else 99
    ct_year = contract_year(row)
    game_ovr = lift(fc26_ovr)

    # ID único del jugador
    base_slug = f"{team_id}-{slugify(nombre)}"
    slug = base_slug
    suffix = 2
    while slug in used_slugs:
        slug = f"{base_slug}-{suffix}"
        suffix += 1
    used_slugs.add(slug)

    attrs = derivar_atributos(pos, game_ovr, pid)
    age = estimate_age(fc26_ovr, potential, ct_year, pid)
    mv = market_value(game_ovr)
    sal = salary(game_ovr)

    return {
        "id": slug,
        "nombre": nombre,
        "posicion": pos,
        "edad": age,
        "dorsal": dorsal,
        "nacionalidad": "ARG",
        "atributos": attrs,
        "moral": 70,
        "condicionFisica": 100,
        "lesionado": {"activa": False, "semanasRestantes": 0},
        "contrato": {"salarioSemanal": sal, "expiraTemporada": ct_year},
        "valorMercado": mv,
        "statsTemporada": {"partidos": 0, "goles": 0, "asistencias": 0, "amarillas": 0, "rojas": 0},
        "esStatGenerado": False,
    }

def main():
    print(f"Leyendo {XLSX}...")
    wb = openpyxl.load_workbook(XLSX)
    ws = wb.active

    # Agrupar jugadores B Nacional por equipo LTA
    equipos_raw: dict[str, list] = {}
    for row in ws.iter_rows(min_row=2, values_only=True):
        if row[16] != "B Nacional":
            continue
        lta_nombre = str(row[14] or "")
        if lta_nombre not in LTA_TO_ID:
            continue
        equipos_raw.setdefault(lta_nombre, []).append(row)

    print(f"Equipos encontrados: {len(equipos_raw)}")

    generados = []
    for lta_nombre, rows in sorted(equipos_raw.items(), key=lambda x: x[0]):
        team_id = LTA_TO_ID[lta_nombre]

        # Ordenar por dorsal
        rows.sort(key=lambda r: int(r[8]) if r[8] is not None else 99)

        # Construir jugadores
        used_slugs: set[str] = set()
        jugadores = [build_jugador(r, team_id, used_slugs) for r in rows]

        # Construir equipo
        equipo_meta = build_equipo_meta(team_id, lta_nombre)
        equipo_meta["jugadores"] = [j["id"] for j in jugadores]

        out = {
            "nota": f"Generado desde LTA MOD 26 V2 (PlayerIDS). {len(jugadores)} jugadores reales.",
            "equipo": equipo_meta,
            "jugadores": jugadores,
        }

        path = os.path.join(OUT_DIR, f"{team_id}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=2)

        avg_ovr = round(sum(lift(int(r[12] or 60)) for r in rows) / len(rows), 1)
        generados.append((team_id, len(jugadores), avg_ovr))
        print(f"  ✓ {team_id:25s}  {len(jugadores)} jugadores  OVR medio: {avg_ovr}")

    print(f"\nTotal equipos generados: {len(generados)}")
    print("Listo. Actualizar data/competitions/primera-nacional-2026.json manualmente.")

if __name__ == "__main__":
    main()
