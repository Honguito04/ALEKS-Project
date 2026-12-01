"""Descripción acotada de los controles visibles de un ejercicio."""
import json
import re
import unicodedata
from enum import StrEnum
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, ValidationError, field_validator, model_validator

from .models import Strict


ToolKey = Annotated[str, Field(pattern=r"^tool_(?:[1-9]|1[0-6])$")]

TOOL_CATALOG = json.loads(Path(__file__).with_name("aleks_tool_catalog.json").read_text(encoding="utf-8"))
VisualTool = StrEnum("VisualTool", {key.upper(): key for key in TOOL_CATALOG})


class PaletteTool(Strict):
    key: ToolKey
    label: str = Field(min_length=1, max_length=60)

    @field_validator("label")
    @classmethod
    def visible_label(cls, value):
        if value != " ".join(value.split()) or "<" in value or ">" in value:
            raise ValueError("Etiqueta de herramienta no admitida")
        if any(unicodedata.category(char)[0] not in "LMN" and unicodedata.category(char) not in ("Sm", "Ps", "Pe")
               and char not in " ,.·'’′″!%°+-" for char in value):
            raise ValueError("Etiqueta de herramienta no admitida")
        return value


class PressTool(Strict):
    tool: ToolKey
    insert: str = Field(min_length=1, max_length=1)

    @field_validator("insert")
    @classmethod
    def math_glyph(cls, value):
        category = unicodedata.category(value)
        if category[0] != "L" and category != "Sm" and value not in ".,()[]{}|!%°′″":
            raise ValueError("La inserción requiere un símbolo matemático")
        return value


class EnterDigits(Strict):
    digits: str = Field(pattern=r"^(?:0|[1-9][0-9]{0,11})$")


class VisualControls(Strict):
    status: Literal["recognized", "uncertain"]
    family: Literal["numeric", "quadratic", "choice", "graph", "unsupported", "unknown"]
    field_count: int = Field(strict=True, ge=0, le=12)
    option_count: int = Field(strict=True, ge=0, le=12)
    tools: list[VisualTool] = Field(max_length=32)
    guidance: list[Annotated[str, Field(min_length=1, max_length=200)]] | None = Field(default=None, min_length=1, max_length=8)
    plan: list[PressTool | EnterDigits] | None = Field(default=None, min_length=1, max_length=12)

    @field_validator("plan", mode="wrap")
    @classmethod
    def discard_invalid_plan(cls, value, handler):
        try:
            return handler(value)
        except ValidationError:
            return None

    @field_validator("guidance")
    @classmethod
    def plain_guidance(cls, steps):
        if steps and any(not step.strip() or not step.isprintable() or
                         re.search(r"</?[a-zA-Z][^>]*>|`|https?://|javascript:|(?:document|window)\.", step, re.I)
                         for step in steps):
            return None
        return steps

    def for_answer(self, palette, proposal):
        if not self.plan:
            return self
        offered = {item.key for item in palette or ()}
        presses = [step for step in self.plan if isinstance(step, PressTool)]
        value = "".join(step.insert if isinstance(step, PressTool) else step.digits for step in self.plan)
        if (self.status == "recognized" and presses and all(step.tool in offered for step in presses)
            and proposal.status == "proposed" and len(proposal.answers) == 1):
            answer = proposal.answers[0]
            if answer.field_key == "answer" and not answer.unit and answer.value.strip() == value:
                return self
        return self.model_copy(update={"plan": None})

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
