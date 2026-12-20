"""Testes sem rede de municipios.py e novo_orgao.py.

    python -m unittest discover -s etl -p 'teste_*.py'
"""

import os
import unittest
from unittest import mock

os.environ.setdefault("SUPABASE_URL", "http://exemplo.invalido")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "nao-usada")

import municipios
import novo_orgao

PILOTO = "1505502,1500602,1508126,1507953"


class Termos(unittest.TestCase):
    def test_reproduz_os_termos_do_piloto(self):
        # Os termos que extrair_fontes.py usava fixos antes desta mudança.
        esperado = {"Paragominas": "PARAGOMINAS", "Altamira": "ALTAMIRA", "Ulianópolis": "ULIAN", "Tailândia": "TAIL"}
        for nome, termo in esperado.items():
            self.assertEqual(municipios.termo_de_busca(nome), termo, nome)

    def test_nome_curto_demais_recusa(self):
        with self.assertRaises(ValueError):
            municipios.termo_de_busca("Ô")

    def test_slug(self):
        self.assertEqual(municipios.slug_de("São Félix do Xingu"), "sao-felix-do-xingu")
        self.assertEqual(municipios.slug_de("Pau D'Arco"), "pau-d-arco")


class ListaDoPiloto(unittest.TestCase):
    def test_mesmos_slugs_e_pastas_de_hoje(self):
        with mock.patch.dict(os.environ, {"MUNICIPIOS_IBGE": PILOTO}):
            m = municipios.montar(municipios.codigos_dos_orgaos())
        self.assertEqual(sorted(m), ["altamira", "paragominas", "tailandia", "ulianopolis"])
        self.assertEqual(
            {s: v["pasta"] for s, v in m.items()},
            {"paragominas": "PARAGOMINAS", "altamira": "ALTAMIRA", "ulianopolis": "ULIAN", "tailandia": "TAIL"},
        )
        self.assertEqual({v["uf"] for v in m.values()}, {"PA"})


IBGE = [
    {"cod": "1500602", "nome": "Altamira", "uf": "PA"},
    {"cod": "2100436", "nome": "Altamira do Maranhão", "uf": "MA"},
    {"cod": "4100707", "nome": "Altamira do Paraná", "uf": "PR"},
    {"cod": "3550308", "nome": "São Paulo", "uf": "SP"},
    {"cod": "1503606", "nome": "Itaituba", "uf": "PA"},
    {"cod": "2211001", "nome": "Teresina", "uf": "PI"},
    {"cod": "1721000", "nome": "Palmas", "uf": "TO"},
    {"cod": "4117602", "nome": "Palmas", "uf": "PR"},
]


class Busca(unittest.TestCase):
    def test_nome_igual_vence_os_que_contem(self):
        achados, _ = novo_orgao.procurar("altamira", IBGE)
        self.assertEqual([m["cod"] for m in achados], ["1500602"])

    def test_sem_acento_e_sem_maiuscula(self):
        achados, _ = novo_orgao.procurar("SAO PAULO", IBGE)
        self.assertEqual([m["cod"] for m in achados], ["3550308"])

    def test_homonimos_voltam_todos(self):
        achados, _ = novo_orgao.procurar("Palmas", IBGE)
        self.assertEqual({m["uf"] for m in achados}, {"TO", "PR"})

    def test_parte_do_nome(self):
        achados, _ = novo_orgao.procurar("Altamira do", IBGE)
        self.assertEqual({m["uf"] for m in achados}, {"MA", "PR"})

    def test_erro_de_digitacao_sugere(self):
        achados, sugestoes = novo_orgao.procurar("Itaitba", IBGE)
        self.assertEqual(achados, [])
        self.assertIn("Itaituba", sugestoes)

    def test_escolha_numerada(self):
        palmas = [m for m in IBGE if m["nome"] == "Palmas"]
        with mock.patch("builtins.input", side_effect=["9", "x", "2"]), mock.patch("builtins.print"):
            self.assertEqual(novo_orgao.escolher(palmas)["uf"], "PR")


class Centro(unittest.TestCase):
    def test_meio_da_caixa(self):
        geom = {"type": "MultiPolygon", "coordinates": [[[[-48.0, -3.0], [-47.0, -3.0], [-47.0, -4.0], [-48.0, -3.0]]]]}
        self.assertEqual(novo_orgao.centro(geom), (-3.5, -47.5))


if __name__ == "__main__":
    unittest.main()
