"""Representación canónica de respuestas numéricas completas, sin evaluar prosa."""
import re
from fractions import Fraction


def normalize_numeric_answer(value: str) -> str:
    """Reduce fracciones equivalentes sin acreditar que resuelvan el ejercicio.

    El límite se aplica antes de convertir los componentes. No se extrae una
    respuesta de una explicación, ni se recalculan decimales o se convierten unidades,
    superíndices o expresiones algebraicas en teclas para el editor.
    """
    text = value.strip()
    for start, end in (("$", "$"), (r"\(", r"\)"), (r"\[", r"\]")):
        if text.startswith(start) and text.endswith(end) and len(text) >= len(start) + len(end):
            text = text[len(start):-len(end)].strip()
            break
    text = text.replace("−", "-")
    if re.fullmatch(r"-?[0-9]{1,12}", text):
        return str(int(text))
    if re.fullmatch(r"-(?:0|[1-9][0-9]{0,11})[.,][0-9]{1,12}", text):
        return text
    fraction = re.fullmatch(r"(-?[0-9]{1,12})\s*[/⁄∕]\s*([0-9]{1,12})", text)
    if fraction:
        numerator, denominator = fraction.groups()
    else:
        latex = re.fullmatch(
            r"(-?)\s*\\(?:frac|dfrac|tfrac)\s*\{\s*(-?[0-9]{1,12})\s*\}\s*\{\s*([0-9]{1,12})\s*\}", text)
        if not latex:
            return value
        prefix, numerator, denominator = latex.groups()
        if prefix and numerator.startswith("-"):
            return value
        numerator = prefix + numerator
    if int(denominator) == 0:
        return value
    reduced = Fraction(int(numerator), int(denominator))
    return f"{reduced.numerator}/{reduced.denominator}"
