"""Puntos exactos para la plantilla de trazado de parábolas de ALEKS."""
import re


_PARABOLA_TASK = re.compile(
    r"traz(?:ar|a) el gráfico de la parábola y\s*=\s*(.+?) "
    r"para trazar la parábola, marcar el vértice y cuatro puntos más, dos a cada lado del vértice\. "
    r"luego hacer clic en el [ií]cono del gráfico\.",
    re.IGNORECASE,
)

_VERTEX_FORM = re.compile(
    r"""
    (?P<direction>[+-])?\s*
    (?:(?P<scale>[0-9]{1,4})\s*(?:[×*⋅]\s*)?)?
    (?P<base>\([^()]*\)|\(\s*\([^()]*\)\s*\)|x)
    \s*\^\s*(?:2|\(\s*2\s*\))\s*
    (?P<height>[+-]\s*[0-9]{1,4})?
    """,
    re.VERBOSE | re.IGNORECASE,
)

_BASE = re.compile(r"x(?:\s*(?P<shift>[+-]\s*[0-9]{1,4}))?", re.IGNORECASE)

_EXPANDED_FORM = re.compile(
    r"""
    (?P<direction>[+-])?\s*
    (?:(?P<scale>[0-9]{1,4})\s*(?:[×*⋅]\s*)?)?
    (?:x|\(\s*x\s*\))\s*\^\s*(?:2|\(\s*2\s*\))
    (?:\s*(?P<linear_sign>[+-])\s*
        (?:(?P<linear>[0-9]{1,4})\s*(?:[×*⋅]\s*)?)?x)?
    (?:\s*(?P<constant>[+-]\s*[0-9]{1,4}))?
    """,
    re.VERBOSE | re.IGNORECASE,
)


def parabola_points(statement: str) -> list[tuple[int, int]] | None:
    """Devuelve cinco puntos enteros para una parábola en forma de vértice o desarrollada."""
    if len(statement) > 8000:
        return None
    task = _PARABOLA_TASK.fullmatch(" ".join(statement.split()))
    if not task:
        return None
    expression = task[1].replace("−", "-")
    formula = _VERTEX_FORM.fullmatch(expression) or _EXPANDED_FORM.fullmatch(expression)
    if not formula:
        return None

    scale = int(formula["scale"] or "1")
    if scale == 0:
        return None
    a = -scale if formula["direction"] == "-" else scale
    if formula.re is _VERTEX_FORM:
        # El lector puede envolver una base ya agrupada: (( x - 3 ))^(2).
        base = _BASE.fullmatch(formula["base"].strip("() "))
        if not base:
            return None
        h = -int((base["shift"] or "0").replace(" ", ""))
        k = int((formula["height"] or "0").replace(" ", ""))
    else:
        b = int(formula["linear"] or "1") if formula["linear_sign"] else 0
        if formula["linear_sign"] == "-":
            b = -b
        c = int((formula["constant"] or "0").replace(" ", ""))
        h, remainder = divmod(-b, 2 * a)
        if remainder:
            return None
        k = a * h**2 + b * h + c
    points = [(h + dx, k + a * dx**2) for dx in (0, -2, -1, 1, 2)]
    # El escritor actual solo confirma coordenadas enteras acotadas.
    return points if all(abs(x) <= 50_000 and abs(y) <= 50_000 for x, y in points) else None
