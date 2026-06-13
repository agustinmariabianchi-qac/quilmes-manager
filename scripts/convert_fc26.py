#!/usr/bin/env python3
"""
convert_fc26.py — Conversor de una sola pasada del dataset Kaggle EA FC 26.

Entrada:  database 2/EAFC26-Men.csv  (16k jugadores, 45 ligas)
Salidas (en data/sources/):
  1) fc26-lpf/<slug>.json     -> un archivo por club de la Primera argentina (LPF),
                                 con jugadores ya mapeados al esquema Atributos del GDD.
  2) fc26-calibration.json    -> perfil estadistico real (media/desvio por posicion y
                                 atributo) de la Primera (LPF) + perfil derivado de
                                 Nacional, para calibrar proceduralGen.

IMPORTANTE: FC 26 solo licencia la Primera Division argentina. Quilmes y la Primera
Nacional NO estan en el dataset. Este script resuelve la categoria Primera (Fase 6+)
y calibra el generador de stats para la categoria Nacional (donde arranca el juego).

Uso:  python3 scripts/convert_fc26.py
"""
import csv
import json
import os
import re
import statistics
import unicodedata
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSV_PATH = os.path.join(ROOT, "database 2", "EAFC26-Men.csv")
OUT_DIR = os.path.join(ROOT, "data", "sources")
TEAMS_DIR = os.path.join(OUT_DIR, "fc26-lpf")

# Diferencia de nivel estimada Primera -> Nacional (en puntos de overall).
# La Primera Nacional argentina rinde ~8 pts por debajo de la Primera.
NACIONAL_DELTA = 8

# Reescalado afín del nivel: rating = LIFT_A * fc26 + LIFT_B.
# FC26 mide a los argentinos en escala mundial (Primera vive en 50-82, media 67.6).
# Como el juego es solo de Argentina, elevamos el promedio y dejamos techo libre
# (87-99) para los mejores de Libertadores, que se importan con la MISMA transformada
# y por tener FC mas alto quedan naturalmente por encima.
# Media Primera 67.6 -> 74 ; estrella 82 -> 86 ; piso 50 -> 60.
LIFT_A = 0.83
LIFT_B = 18.0


def lift(x: float) -> float:
    return LIFT_A * x + LIFT_B

# FC26 Position -> Posicion del GDD
POS_MAP = {
    "GK": "ARQ",
    "CB": "DEF", "RB": "DEF", "LB": "DEF", "RWB": "DEF", "LWB": "DEF",
    "CDM": "MED", "CM": "MED", "CAM": "MED", "RM": "MED", "LM": "MED",
    "ST": "DEL", "CF": "DEL", "RW": "DEL", "LW": "DEL",
}


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s


def num(v, default=0):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return default


def clamp(x, lo=1, hi=99):
    return max(lo, min(hi, x))


def lift_attrs(attrs: dict) -> dict:
    """Aplica el reescalado afin a cada atributo (salvo los placeholders en 1)."""
    return {k: (v if v <= 1 else clamp(round(lift(v)))) for k, v in attrs.items()}


def map_atributos(row: dict) -> dict:
    """FC26 (PAC/SHO/PAS/DRI/DEF/PHY + GK cols) -> Atributos del GDD (1-99)."""
    pos = POS_MAP.get(row["Position"], "MED")
    if pos == "ARQ":
        gk = [num(row[c]) for c in
              ("GK Diving", "GK Handling", "GK Kicking", "GK Positioning", "GK Reflexes")]
        gk = [x for x in gk if x] or [50]
        return {
            "ataque": 1,
            "defensa": round((num(row["GK Positioning"]) + num(row["GK Reflexes"]) +
                              num(row["GK Diving"])) / 3) or 50,
            "pase": num(row["GK Kicking"]) or 50,
            "fisico": num(row["Strength"]) or num(row["PHY"]) or 50,
            "arquero": round(sum(gk) / len(gk)),
        }
    pac, sho, pas = num(row["PAC"]), num(row["SHO"]), num(row["PAS"])
    dri, dfn, phy = num(row["DRI"]), num(row["DEF"]), num(row["PHY"])
    return {
        "ataque": round(0.6 * sho + 0.4 * dri),
        "defensa": round(0.7 * dfn + 0.3 * phy),
        "pase": pas,
        "fisico": round(0.5 * pac + 0.5 * phy),
        "arquero": 1,
    }


def main():
    os.makedirs(TEAMS_DIR, exist_ok=True)
    teams = defaultdict(list)
    # stats[posicion][atributo] = [valores...]  (solo LPF, para calibracion)
    stats = defaultdict(lambda: defaultdict(list))
    ovr_by_pos = defaultdict(list)

    with open(CSV_PATH, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row["League"] != "LPF":
                continue
            pos = POS_MAP.get(row["Position"], "MED")
            attrs = map_atributos(row)
            player = {
                "nombreFC26": row["Name"],
                "posicion": pos,
                "posicionFC26": row["Position"],
                "edad": num(row["Age"]),
                "nacionalidad": row["Nation"],
                "ovrFC26": num(row["OVR"]),
                "atributos": lift_attrs(attrs),  # ya en la escala del juego
            }
            teams[row["Team"]].append(player)
            ovr_by_pos[pos].append(num(row["OVR"]))
            for k, v in attrs.items():
                if not (pos == "ARQ" and k == "ataque") and not (pos != "ARQ" and k == "arquero"):
                    stats[pos][k].append(v)

    # 1) Un JSON por club
    for team, players in sorted(teams.items()):
        players.sort(key=lambda p: -p["ovrFC26"])
        path = os.path.join(TEAMS_DIR, f"{slugify(team)}.json")
        with open(path, "w", encoding="utf-8") as fp:
            json.dump({"equipoFC26": team, "liga": "LPF",
                       "cantidad": len(players), "jugadores": players},
                      fp, ensure_ascii=False, indent=2)

    # 2) Perfil de calibracion (ya reescalado a la escala del juego)
    def profile(shift=0):
        prof = {}
        for pos, attrs in stats.items():
            ovr_vals = [lift(o - shift) for o in ovr_by_pos[pos]]
            prof[pos] = {"n": len(ovr_by_pos[pos]),
                         "ovr": {"media": round(statistics.mean(ovr_vals), 1),
                                 "desvio": round(statistics.pstdev(ovr_vals), 1)}}
            for attr, vals in attrs.items():
                lv = [clamp(lift(v - shift)) for v in vals]
                prof[pos][attr] = {"media": round(statistics.mean(lv), 1),
                                   "desvio": round(statistics.pstdev(lv), 1),
                                   "min": round(min(lv)), "max": round(max(lv))}
        return prof

    calibration = {
        "fuente": "EA FC 26 (Kaggle) — liga LPF (Primera Division argentina)",
        "nota": "Quilmes y Primera Nacional NO estan en FC26. El perfil 'nacional' se "
                f"deriva restando {NACIONAL_DELTA} pts al perfil real de Primera. "
                "Todos los valores ya estan reescalados a la escala del juego.",
        "reescalado": {"formula": "rating = LIFT_A * fc26 + LIFT_B",
                       "LIFT_A": LIFT_A, "LIFT_B": LIFT_B,
                       "techoLibertadores": "los valores 87-99 quedan para importar "
                       "planteles de Libertadores con la misma transformada"},
        # Mapeo valor de mercado (transfermarkt.com.ar, EUR) -> overall, para la
        # Primera Nacional (no esta en FC26). Curva logaritmica: el valor es
        # exponencial respecto del nivel. Anclas a VALIDAR con datos reales en Fase 1.
        "valorMercadoARating": {
            "formula": "rating = round(clamp(K * log10(valorEUR) + C, MIN, MAX))",
            "K": 14.5, "C": -8.0, "MIN": 58, "MAX": 88,
            "anclas": {"175000": 68, "350000": 72, "1000000": 79},
            "nota": "Validado contra el plantel real de Quilmes 2026 (transfermarkt.com.ar): "
                    "regular ~175k->68, mejor del plantel (Lavezzi 350k)->72, "
                    "juveniles/suplentes piso 58. Estrella de Nacional (~1M)->79."},
        "jugadoresAnalizados": sum(len(p) for p in teams.values()),
        "clubes": len(teams),
        "primera": profile(0),
        "nacional": profile(NACIONAL_DELTA),
    }
    with open(os.path.join(OUT_DIR, "fc26-calibration.json"), "w", encoding="utf-8") as fp:
        json.dump(calibration, fp, ensure_ascii=False, indent=2)

    print(f"OK: {len(teams)} clubes LPF -> {TEAMS_DIR}")
    print(f"OK: calibracion -> {os.path.join(OUT_DIR, 'fc26-calibration.json')}")
    print(f"Jugadores procesados: {calibration['jugadoresAnalizados']}")


if __name__ == "__main__":
    main()
