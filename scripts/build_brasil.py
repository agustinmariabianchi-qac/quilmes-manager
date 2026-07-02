#!/usr/bin/env python3
"""
build_brasil.py — Genera data/sources/fc26-exterior/libertadores-brasil/ (12 clubes).

FC 26 no licencia el Brasileirão, así que los planteles se curan a mano: identidad
REAL (temporada 2025/26, conocimiento del modelo) + stats derivadas por calibración.
Mismo método que la B Nacional (convert_lta_mod.py): el OVR objetivo ya está en la
escala del juego (post-transformada 0.83·fc26+18) y los atributos se derivan del
perfil por posición de fc26-calibration.json escalado a ese OVR, con ajuste fino
para que calcularMedia(posicion, atributos) == OVR exacto.

Referencias de escala (media titular in-game, top-11 por calcularMedia):
  River 80.2 / Boca 78.4 (fc26-lpf) · Peñarol 74.9 / Colo-Colo 74.4 (libertadores)
  → Flamengo/Palmeiras ~80.2-80.4 (élite, por encima de River/Boca)
  → Botafogo/São Paulo/Atlético-MG ~76.5-77 · resto ~75-76.5

Re-ejecutable e idempotente (regenera solo libertadores-brasil/). Editar la tabla
CLUBES para ajustar planteles a mano y volver a correr.

Uso: python3 scripts/build_brasil.py
"""
import json
import os
import random
import re
import shutil
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CALIBRACION = os.path.join(ROOT, "data", "sources", "fc26-calibration.json")
OUT_DIR = os.path.join(ROOT, "data", "sources", "fc26-exterior", "libertadores-brasil")

LIGA = "libertadores-brasil"
REGION = "sudamerica"
PAIS = "Brazil"
TIER = 3  # Libertadores (incl. Brasil) — PLAN-EXTERIOR §4

# Transformada del proyecto (solo para back-computar ovrFC26 y mantener el shape).
LIFT_A = 0.83
LIFT_B = 18.0

POS_MAP = {
    "GK": "ARQ",
    "CB": "DEF", "RB": "DEF", "LB": "DEF", "RWB": "DEF", "LWB": "DEF",
    "CDM": "MED", "CM": "MED", "CAM": "MED", "RM": "MED", "LM": "MED",
    "ST": "DEL", "CF": "DEL", "RW": "DEL", "LW": "DEL",
}

# Pesos de la media por posición (de src/data/proceduralGen.ts — mantener en sync).
PESOS = {
    "ARQ": {"arquero": 0.55, "defensa": 0.20, "fisico": 0.15, "pase": 0.10},
    "DEF": {"defensa": 0.45, "fisico": 0.25, "pase": 0.20, "ataque": 0.10},
    "MED": {"pase": 0.35, "ataque": 0.25, "defensa": 0.20, "fisico": 0.20},
    "DEL": {"ataque": 0.45, "fisico": 0.25, "pase": 0.20, "defensa": 0.10},
}

# ── Planteles curados 2025/26 (nombre, posición FC26, edad, nacionalidad, OVR juego) ──
# OVR ya en escala del juego. Nacionalidad en código de 3 letras (BRA default real).
CLUBES: dict[str, list[tuple[str, str, int, str, int]]] = {
    "Flamengo": [
        ("Agustín Rossi", "GK", 30, "ARG", 80),
        ("Guillermo Varela", "RB", 33, "URU", 76),
        ("Emerson Royal", "RB", 27, "BRA", 77),
        ("Léo Ortiz", "CB", 30, "BRA", 81),
        ("Léo Pereira", "CB", 30, "BRA", 80),
        ("Danilo", "CB", 34, "BRA", 79),
        ("Alex Sandro", "LB", 35, "BRA", 77),
        ("Ayrton Lucas", "LB", 28, "BRA", 78),
        ("Erick Pulgar", "CDM", 32, "CHI", 79),
        ("Jorginho", "CM", 34, "ITA", 80),
        ("Saúl Ñíguez", "CM", 31, "ESP", 78),
        ("Nicolás de la Cruz", "CAM", 29, "URU", 81),
        ("Giorgian de Arrascaeta", "CAM", 32, "URU", 84),
        ("Luiz Araújo", "RW", 30, "BRA", 78),
        ("Samuel Lino", "LW", 26, "BRA", 79),
        ("Gonzalo Plata", "RW", 25, "ECU", 78),
        ("Pedro", "ST", 29, "BRA", 83),
        ("Bruno Henrique", "ST", 35, "BRA", 78),
    ],
    "Palmeiras": [
        ("Weverton", "GK", 38, "BRA", 80),
        ("Carlos Miguel", "GK", 27, "BRA", 76),
        ("Khellven", "RB", 25, "BRA", 75),
        ("Agustín Giay", "RB", 22, "ARG", 76),
        ("Gustavo Gómez", "CB", 33, "PAR", 81),
        ("Murilo", "CB", 29, "BRA", 80),
        ("Bruno Fuchs", "CB", 27, "BRA", 75),
        ("Joaquín Piquerez", "LB", 27, "URU", 80),
        ("Aníbal Moreno", "CDM", 27, "ARG", 80),
        ("Emiliano Martínez", "CDM", 27, "URU", 77),
        ("Lucas Evangelista", "CM", 31, "BRA", 76),
        ("Andreas Pereira", "CAM", 30, "BRA", 80),
        ("Raphael Veiga", "CAM", 30, "BRA", 81),
        ("Maurício", "CAM", 24, "BRA", 79),
        ("Felipe Anderson", "RM", 33, "BRA", 78),
        ("Vitor Roque", "ST", 21, "BRA", 81),
        ("José Manuel López", "ST", 25, "ARG", 82),
        ("Ramón Sosa", "LW", 26, "PAR", 76),
    ],
    "Botafogo": [
        ("Léo Linck", "GK", 24, "BRA", 74),
        ("Vitinho", "RB", 32, "BRA", 75),
        ("Mateo Ponte", "RB", 22, "URU", 74),
        ("Alexander Barboza", "CB", 30, "ARG", 77),
        ("David Ricardo", "CB", 23, "BRA", 74),
        ("Alex Telles", "LB", 33, "BRA", 77),
        ("Cuiabano", "LB", 25, "BRA", 75),
        ("Gregore", "CDM", 31, "BRA", 77),
        ("Marlon Freitas", "CDM", 31, "BRA", 76),
        ("Danilo", "CM", 24, "BRA", 75),
        ("Newton", "CM", 24, "BRA", 74),
        ("Jefferson Savarino", "CAM", 29, "VEN", 79),
        ("Santiago Rodríguez", "CAM", 26, "URU", 76),
        ("Artur", "RW", 27, "BRA", 76),
        ("Matheus Martins", "LW", 22, "BRA", 75),
        ("Jeffinho", "LW", 26, "BRA", 74),
        ("Arthur Cabral", "ST", 27, "BRA", 78),
        ("Joaquín Correa", "ST", 31, "ARG", 77),
    ],
    "São Paulo": [
        ("Rafael", "GK", 36, "BRA", 78),
        ("Young", "GK", 25, "BRA", 72),
        ("Cédric Soares", "RB", 34, "POR", 74),
        ("Igor Vinícius", "RB", 29, "BRA", 74),
        ("Robert Arboleda", "CB", 34, "ECU", 77),
        ("Alan Franco", "CB", 29, "ARG", 76),
        ("Nahuel Ferraresi", "CB", 27, "VEN", 75),
        ("Enzo Díaz", "LB", 30, "ARG", 75),
        ("Wendell", "LB", 32, "BRA", 76),
        ("Pablo Maia", "CDM", 24, "BRA", 76),
        ("Alisson", "CM", 32, "BRA", 75),
        ("Damián Bobadilla", "CM", 24, "PAR", 75),
        ("Marcos Antônio", "CM", 26, "BRA", 74),
        ("Oscar", "CAM", 34, "BRA", 80),
        ("Lucas Moura", "RW", 33, "BRA", 79),
        ("Ferreirinha", "LW", 28, "BRA", 75),
        ("Luciano", "ST", 32, "BRA", 78),
        ("Jonathan Calleri", "ST", 32, "ARG", 78),
    ],
    "Atlético Mineiro": [
        ("Everson", "GK", 35, "BRA", 77),
        ("Gabriel Delfim", "GK", 23, "BRA", 70),
        ("Natanael", "RB", 24, "BRA", 74),
        ("Renzo Saravia", "RB", 32, "ARG", 73),
        ("Lyanco", "CB", 29, "BRA", 76),
        ("Junior Alonso", "CB", 33, "PAR", 76),
        ("Iván Román", "CB", 20, "CHI", 74),
        ("Guilherme Arana", "LB", 29, "BRA", 78),
        ("Alan Franco", "CDM", 27, "ECU", 76),
        ("Fausto Vera", "CDM", 26, "ARG", 74),
        ("Gabriel Menino", "CM", 25, "BRA", 74),
        ("Igor Gomes", "CM", 27, "BRA", 74),
        ("Gustavo Scarpa", "CAM", 32, "BRA", 78),
        ("Bernard", "LM", 33, "BRA", 76),
        ("Tomás Cuello", "LW", 26, "ARG", 75),
        ("Rony", "RW", 30, "BRA", 76),
        ("Hulk", "ST", 39, "BRA", 80),
        ("Júnior Santos", "ST", 31, "BRA", 74),
    ],
    "Corinthians": [
        ("Hugo Souza", "GK", 27, "BRA", 78),
        ("Felipe Longo", "GK", 20, "BRA", 70),
        ("Matheuzinho", "RB", 25, "BRA", 75),
        ("Félix Torres", "CB", 29, "ECU", 74),
        ("Gustavo Henrique", "CB", 33, "BRA", 74),
        ("André Ramalho", "CB", 34, "BRA", 74),
        ("Cacá", "CB", 27, "BRA", 74),
        ("Matheus Bidu", "LB", 26, "BRA", 74),
        ("Hugo", "LB", 29, "BRA", 73),
        ("Raniele", "CDM", 29, "BRA", 75),
        ("José Martínez", "CDM", 31, "VEN", 74),
        ("Charles", "CM", 30, "BRA", 74),
        ("André Carrillo", "CM", 35, "PER", 74),
        ("Rodrigo Garro", "CAM", 28, "ARG", 78),
        ("Memphis Depay", "ST", 32, "NED", 80),
        ("Yuri Alberto", "ST", 25, "BRA", 78),
        ("Ángel Romero", "RW", 34, "PAR", 75),
        ("Talles Magno", "LW", 24, "BRA", 74),
    ],
    "Fluminense": [
        ("Fábio", "GK", 45, "BRA", 77),
        ("Vitor Eudes", "GK", 27, "BRA", 70),
        ("Samuel Xavier", "RB", 35, "BRA", 74),
        ("Guga", "RB", 27, "BRA", 74),
        ("Thiago Silva", "CB", 41, "BRA", 80),
        ("Ignácio", "CB", 28, "BRA", 75),
        ("Juan Freytes", "CB", 25, "ARG", 74),
        ("Renê", "LB", 33, "BRA", 74),
        ("Gabriel Fuentes", "LB", 29, "COL", 73),
        ("Martinelli", "CDM", 24, "BRA", 76),
        ("Facundo Bernal", "CDM", 23, "URU", 74),
        ("Hércules", "CM", 25, "BRA", 75),
        ("Paulo Henrique Ganso", "CAM", 36, "BRA", 76),
        ("Agustín Canobbio", "RW", 27, "URU", 75),
        ("Kevin Serna", "LW", 28, "COL", 75),
        ("Yeferson Soteldo", "LW", 29, "VEN", 75),
        ("Everaldo", "ST", 32, "BRA", 74),
        ("Germán Cano", "ST", 38, "ARG", 76),
    ],
    "Grêmio": [
        ("Tiago Volpi", "GK", 35, "BRA", 76),
        ("Gabriel Grando", "GK", 25, "BRA", 71),
        ("João Pedro", "RB", 29, "BRA", 74),
        ("Walter Kannemann", "CB", 35, "ARG", 75),
        ("Jemerson", "CB", 33, "BRA", 74),
        ("Wagner Leonardo", "CB", 26, "BRA", 74),
        ("Marlon", "LB", 30, "BRA", 74),
        ("Mathías Villasanti", "CDM", 29, "PAR", 77),
        ("Gustavo Cuéllar", "CDM", 33, "COL", 74),
        ("Arthur", "CM", 29, "BRA", 77),
        ("Edenilson", "CM", 36, "BRA", 73),
        ("Franco Cristaldo", "CAM", 29, "ARG", 75),
        ("Miguel Monsalve", "CAM", 22, "COL", 74),
        ("Alysson", "RW", 20, "BRA", 75),
        ("Cristian Pavón", "RW", 30, "ARG", 74),
        ("Alexander Aravena", "LW", 24, "CHI", 74),
        ("Martin Braithwaite", "ST", 35, "DEN", 77),
        ("Carlos Vinícius", "ST", 31, "BRA", 75),
    ],
    "Internacional": [
        ("Sergio Rochet", "GK", 33, "URU", 78),
        ("Anthoni", "GK", 24, "BRA", 72),
        ("Braian Aguirre", "RB", 25, "ARG", 74),
        ("Alan Benítez", "RB", 32, "PAR", 74),
        ("Vitão", "CB", 26, "BRA", 76),
        ("Agustín Rogel", "CB", 30, "URU", 74),
        ("Victor Gabriel", "CB", 21, "BRA", 73),
        ("Alexandro Bernabei", "LB", 25, "ARG", 75),
        ("Fernando", "CDM", 38, "BRA", 74),
        ("Thiago Maia", "CDM", 29, "BRA", 75),
        ("Bruno Henrique", "CM", 36, "BRA", 73),
        ("Alan Patrick", "CAM", 34, "BRA", 79),
        ("Bruno Tabata", "CAM", 29, "BRA", 74),
        ("Wesley", "RW", 26, "BRA", 75),
        ("Johan Carbonero", "LW", 26, "COL", 75),
        ("Ricardo Mathias", "ST", 20, "BRA", 73),
        ("Rafael Borré", "ST", 31, "COL", 77),
        ("Enner Valencia", "ST", 37, "ECU", 75),
    ],
    "Cruzeiro": [
        ("Cássio", "GK", 39, "BRA", 77),
        ("Fagner", "RB", 37, "BRA", 74),
        ("William", "RB", 31, "BRA", 73),
        ("Fabrício Bruno", "CB", 30, "BRA", 77),
        ("Jonathan Jesus", "CB", 25, "BRA", 73),
        ("Lucas Villalba", "CB", 26, "ARG", 74),
        ("Kaiki", "LB", 22, "BRA", 74),
        ("Marlon", "LB", 31, "BRA", 74),
        ("Lucas Romero", "CDM", 32, "ARG", 76),
        ("Walace", "CDM", 31, "BRA", 75),
        ("Lucas Silva", "CDM", 33, "BRA", 73),
        ("Matheus Henrique", "CM", 28, "BRA", 76),
        ("Christian", "CM", 26, "BRA", 75),
        ("Matheus Pereira", "CAM", 30, "BRA", 79),
        ("Luis Sinisterra", "LW", 27, "COL", 76),
        ("Wanderson", "LW", 31, "BRA", 74),
        ("Gabriel Barbosa", "ST", 29, "BRA", 77),
        ("Kaio Jorge", "ST", 24, "BRA", 79),
    ],
    "Vasco da Gama": [
        ("Léo Jardim", "GK", 31, "BRA", 77),
        ("Daniel Fuzato", "GK", 29, "BRA", 71),
        ("Paulo Henrique", "RB", 30, "BRA", 75),
        ("Puma Rodríguez", "RB", 29, "URU", 73),
        ("João Victor", "CB", 27, "BRA", 74),
        ("Carlos Cuesta", "CB", 27, "COL", 74),
        ("Robert Renan", "CB", 22, "BRA", 73),
        ("Lucas Piton", "LB", 25, "BRA", 75),
        ("Hugo Moura", "CDM", 28, "BRA", 74),
        ("Jair", "CDM", 31, "BRA", 73),
        ("Tchê Tchê", "CM", 33, "BRA", 73),
        ("Philippe Coutinho", "CAM", 34, "BRA", 78),
        ("Nuno Moreira", "LW", 26, "POR", 75),
        ("Rayan", "ST", 20, "BRA", 77),
        ("Pablo Vegetti", "ST", 37, "ARG", 76),
        ("David", "LW", 30, "BRA", 74),
        ("Andrés Gómez", "RW", 23, "COL", 74),
    ],
    "Bahia": [
        ("Marcos Felipe", "GK", 30, "BRA", 75),
        ("Ronaldo", "GK", 24, "BRA", 71),
        ("Gilberto", "RB", 33, "BRA", 74),
        ("David Duarte", "CB", 30, "BRA", 73),
        ("Gabriel Xavier", "CB", 32, "BRA", 74),
        ("Santiago Ramos Mingo", "CB", 27, "ARG", 74),
        ("Luciano Juba", "LB", 27, "BRA", 76),
        ("Iago Borduchi", "LB", 28, "BRA", 74),
        ("Caio Alexandre", "CDM", 27, "BRA", 75),
        ("Nicolás Acevedo", "CDM", 28, "URU", 74),
        ("Jean Lucas", "CM", 28, "BRA", 77),
        ("Rodrigo Nestor", "CM", 25, "BRA", 74),
        ("Éverton Ribeiro", "CAM", 37, "BRA", 76),
        ("Cauly", "CAM", 30, "BRA", 75),
        ("Ademir", "RW", 31, "BRA", 74),
        ("Erick Pulga", "LW", 25, "BRA", 75),
        ("Willian José", "ST", 34, "BRA", 74),
        ("Luciano Rodríguez", "ST", 24, "URU", 76),
    ],
}


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s


def calcular_media(pos: str, attrs: dict) -> float:
    return sum(attrs[k] * w for k, w in PESOS[pos].items())


def cargar_medianas() -> dict:
    """Perfil 'primera' de fc26-calibration.json (medias por posición y atributo)."""
    with open(CALIBRACION, encoding="utf-8") as f:
        perfil = json.load(f)["primera"]
    medianas = {}
    for pos, datos in perfil.items():
        medianas[pos] = {
            attr: datos[attr]["media"]
            for attr in ("ataque", "defensa", "pase", "fisico", "arquero")
            if attr in datos
        }
        # Atributo irrelevante por convención del converter: queda en 1.
        medianas[pos].setdefault("ataque", 1)
        medianas[pos].setdefault("arquero", 1)
    return medianas


def derivar_atributos(pos: str, game_ovr: int, seed: str, medianas: dict) -> dict:
    """Mismo procedimiento que convert_lta_mod.py: perfil escalado + ruido + ajuste."""
    rng = random.Random(seed)
    meds = medianas[pos]
    pesos = PESOS[pos]

    ovr_medianas = sum(meds[k] * pesos.get(k, 0) for k in pesos)
    escala = game_ovr / ovr_medianas if ovr_medianas > 0 else 1.0

    attrs = {}
    for attr, med in meds.items():
        if med <= 1:
            attrs[attr] = 1
        else:
            ruido = rng.gauss(0, 2.5)
            attrs[attr] = max(30, min(95, round(med * escala + ruido)))

    # Ajuste fino: la media ponderada debe dar game_ovr exacto.
    delta = round(game_ovr - calcular_media(pos, attrs))
    if delta != 0:
        primario = max(pesos, key=pesos.get)
        attrs[primario] = max(30, min(95, attrs[primario] + delta))

    orden = ("ataque", "defensa", "pase", "fisico", "arquero")
    return {k: attrs[k] for k in orden}


def main():
    medianas = cargar_medianas()

    if os.path.isdir(OUT_DIR):
        shutil.rmtree(OUT_DIR)
    os.makedirs(OUT_DIR)

    total = 0
    for club, filas in CLUBES.items():
        jugadores = []
        for nombre, pos_fc26, edad, nac, ovr in filas:
            pos = POS_MAP[pos_fc26]
            jugadores.append({
                "nombreFC26": nombre,
                "posicion": pos,
                "posicionFC26": pos_fc26,
                "edad": edad,
                "nacionalidad": nac,
                # Back-computado solo para mantener el shape de fc26-exterior:
                # el OVR de la tabla ya está en la escala del juego.
                "ovrFC26": round((ovr - LIFT_B) / LIFT_A),
                "atributos": derivar_atributos(pos, ovr, f"{club}:{nombre}", medianas),
            })
        # Mismo orden que el converter: mejor OVR primero (estable por índice).
        jugadores.sort(key=lambda j: -calcular_media(j["posicion"], j["atributos"]))
        total += len(jugadores)

        payload = {
            "nota": "Plantel curado 2025/26 (FC26 no licencia el Brasileirão): "
                    "nombres reales, stats derivadas por calibración (build_brasil.py).",
            "equipoFC26": club,
            "liga": LIGA,
            "region": REGION,
            "pais": PAIS,
            "tierExterior": TIER,
            "cantidad": len(jugadores),
            "jugadores": jugadores,
        }
        path = os.path.join(OUT_DIR, f"{slugify(club)}.json")
        with open(path, "w", encoding="utf-8") as fp:
            json.dump(payload, fp, ensure_ascii=False, indent=2)

        medias = sorted(
            (calcular_media(j["posicion"], j["atributos"]) for j in jugadores),
            reverse=True,
        )
        titular = sum(medias[:11]) / 11
        print(f"  {club:18s} {len(jugadores):2d} jugadores | media titular {titular:.1f} "
              f"| top3 {[round(m) for m in medias[:3]]}")

    print(f"OK: {len(CLUBES)} clubes / {total} jugadores -> {OUT_DIR}")
    size = sum(os.path.getsize(os.path.join(OUT_DIR, f)) for f in os.listdir(OUT_DIR))
    print(f"Tamano en disco: {size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
