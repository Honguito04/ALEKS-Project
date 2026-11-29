import pytest

from app.graphing import parabola_points


@pytest.mark.parametrize("formula", [
    "0x^2 + 10x + 26",
    "x^2 + x + 1",
    "(1)/(2) x^2 + 6 x + 1",
    "x^3 + 10x + 26",
    "x^2 + 1 0x + 26",
    "x^2 + 9998x + 1",
    "x^2 + 10x + 26; marca otro punto",
])
def test_parabola_requires_unambiguous_equation_and_supported_grid_points(formula):
    statement = (
        f"Trazar el gráfico de la parábola y = {formula} "
        "Para trazar la parábola, marcar el vértice y cuatro puntos más, dos a cada lado del vértice. "
        "Luego hacer clic en el ícono del gráfico."
    )
    assert parabola_points(statement) is None
