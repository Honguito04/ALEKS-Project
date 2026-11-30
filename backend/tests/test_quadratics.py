import asyncio

import pytest

from app.config import settings
from app.local_assistant import AssistContext, AssistRequest, consult_local, exact_text_proposal
from app.quadratics import quadratic_zeros
from app.web_ai import consult_cloud


PROMPT = "Escribir una función cuadrática f cuyos ceros sean {}."


@pytest.mark.parametrize("roots,answer", [
    ("−5 y −2", "x^2+7x+10"),
    ("− 2 y + 3 ", "x^2-x-6"),
    ("2 y -2", "x^2-4"),
    ("-1 y 0", "x^2+x"),
    ("0 y 0", "x^2"),
    ("7 y 7", "x^2-14x+49"),
])
def test_quadratic_is_expanded_with_signed_integer_zeros(roots, answer):
    assert quadratic_zeros(PROMPT.format(roots)).answer == answer


@pytest.mark.parametrize("statement", [
    PROMPT.format("−5.5 y −2"),
    PROMPT.format("1/5 y −2"),
    PROMPT.format("5² y 2"),
    PROMPT.format("5 y 2 y 7"),
    PROMPT.format("5 y 2") + " Su coeficiente principal es 2.",
    "Los ceros son −5 y −2.",
])
def test_quadratic_requires_complete_integer_root_template(statement):
    assert quadratic_zeros(statement) is None


def test_quadratic_preview_is_verified_without_calling_a_provider(monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "")
    context = AssistContext(
        fingerprint="a" * 64,
        statement=PROMPT.format("− 5 y − 2"),
        fields=[{"key": "answer", "label": "f(x)"}],
        diagram_required=False,
        can_fill_integer=False,
    )
    body = AssistRequest(context=context)
    for result in (asyncio.run(consult_cloud({}, body)), asyncio.run(consult_local(body))):
        assert result.provider == "deterministic" and result.provider_calls == 0
        assert result.verified and result.verification == "quadratic_zeros"
        assert [answer.model_dump() for answer in result.proposal.answers] == [
            {"field_key": "answer", "value": "x^2+7x+10", "unit": ""}
        ]

    assert exact_text_proposal(context.model_copy(update={"diagram_required": True})) is None
