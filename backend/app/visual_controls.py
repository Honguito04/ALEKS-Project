"""Descripción acotada de los controles visibles de un ejercicio."""
from typing import Literal

from pydantic import Field, model_validator

from .models import Strict


class VisualControls(Strict):
    status: Literal["recognized", "uncertain"]
    family: Literal["numeric", "quadratic", "choice", "graph", "unsupported", "unknown"]
    field_count: int = Field(strict=True, ge=0, le=12)
    option_count: int = Field(strict=True, ge=0, le=12)
    tools: list[Literal["fraction", "exponent", "cm", "cm2", "cm3", "pencil", "curve"]] = Field(max_length=7)

    @model_validator(mode="after")
    def coherent(self):
        if len(set(self.tools)) != len(self.tools):
            raise ValueError("Herramientas repetidas")
        if self.status == "uncertain":
            if self.family != "unknown" or self.field_count or self.option_count:
                raise ValueError("El tipo y los conteos inciertos requieren valores desconocidos")
        elif self.family == "unknown":
            raise ValueError("Formato reconocido sin tipo")
        if self.family == "choice":
            if self.field_count or self.option_count < 2:
                raise ValueError("Conteo de opciones incoherente")
        elif self.option_count:
            raise ValueError("Opciones fuera de un ejercicio de selección")
        if self.family == "quadratic" and self.field_count != 1:
            raise ValueError("Una cuadrática requiere un solo recuadro")
        if self.family == "numeric" and not self.field_count:
            raise ValueError("Una respuesta numérica requiere algún recuadro")
        if self.family in ("graph", "unsupported") and self.field_count:
            raise ValueError("Conteo de recuadros incompatible")
        return self
