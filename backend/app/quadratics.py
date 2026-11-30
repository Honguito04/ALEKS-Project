"""Solución exacta de la plantilla de funciones cuadráticas con dos ceros."""
import re
import unicodedata
from dataclasses import dataclass


_INTEGER_ROOT = r"(?:[+-] ?)?(?:0|[1-9][0-9]{0,5})"
_QUADRATIC_TASK = re.compile(
    r"escribir una funci[oó]n cuadr[aá]tica f cuyos ceros sean "
    rf"({_INTEGER_ROOT}) y ({_INTEGER_ROOT}) ?\.",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class QuadraticZeros:
    answer: str
    explanation: str


def quadratic_zeros(statement: str) -> QuadraticZeros | None:
    """Construye una cuadrática mónica si el enunciado completo da dos ceros enteros."""
    text = " ".join(unicodedata.normalize("NFC", statement).replace("−", "-").split())
    task = _QUADRATIC_TASK.fullmatch(text)
    if not task:
        return None

    first, second = (int(root.replace(" ", "")) for root in task.groups())
    linear = -(first + second)
    constant = first * second
    answer = "x^2"
    if linear:
        sign = "+" if linear > 0 else "-"
        coefficient = str(abs(linear)) if abs(linear) != 1 else ""
        answer += f"{sign}{coefficient}x"
    if constant:
        answer += f"{constant:+d}"
    explanation = (
        f"Los ceros {first} y {second} se obtienen con f(x) = (x − ({first}))(x − ({second})). "
        f"Al multiplicar los factores se obtiene f(x) = {answer}."
    )
    return QuadraticZeros(answer, explanation)
