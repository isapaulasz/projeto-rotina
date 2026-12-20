import { randomUUID } from "node:crypto";
import type { ColunaAviso } from "@rotina/core";
/**
 * Testa RepositorioDB: reivindicar (aviso único), liberar, tentativas.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { RepositorioDB } from "../src/db/repositorio.js";
import { atividades, usuarios } from "../src/db/schema.js";
import { criarDbTeste } from "./helpers/db.js";

const DATA = "2026-12-19";
const BELEM = "America/Belem";

async function montarRepo() {
  const db = criarDbTeste();
  const repo = new RepositorioDB(db as any);

  const usuarioId = randomUUID();
  const atividadeId = randomUUID();

  await db.insert(usuarios).values({
    id: usuarioId,
    chatTelegram: "9900",
    nome: "Teste",
    fuso: BELEM,
    criadoEm: Date.now(),
  });

  await db.insert(atividades).values({
    id: atividadeId,
    usuarioId,
    titulo: "Teste",
    horarioLimite: "08:00",
    diasSemana: "[1,2,3,4,5,6,7]",
    avisaCumprimento: false,
    desde: DATA,
    arquivada: false,
  });

  return { repo, atividadeId, db };
}

describe("RepositorioDB", () => {
  it("obterOuCriarOcorrencia: cria uma nova com estado pendente", async () => {
    const { repo, atividadeId } = await montarRepo();
    const o = await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    expect(o.estado).toBe("pendente");
    expect(o.detectadoComAtraso).toBe(false);
  });

  it("obterOuCriarOcorrencia: idempotente — não cria duplicata", async () => {
    const { repo, atividadeId } = await montarRepo();
    await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    const o = await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    expect(o.estado).toBe("pendente");
  });

  it("reivindicar: primeira chamada retorna true, segunda retorna false", async () => {
    const { repo, atividadeId } = await montarRepo();
    await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    const agora = Date.now();
    const col: ColunaAviso = "lembrete_em";

    const r1 = await repo.reivindicar(atividadeId, DATA, col, agora);
    const r2 = await repo.reivindicar(atividadeId, DATA, col, agora + 1000);

    expect(r1).toBe(true);
    expect(r2).toBe(false);
  });

  it("liberar: permite reivindicar novamente", async () => {
    const { repo, atividadeId } = await montarRepo();
    await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    const col: ColunaAviso = "aviso_descumprimento_em";

    await repo.reivindicar(atividadeId, DATA, col, Date.now());
    await repo.liberar(atividadeId, DATA, col);
    const r = await repo.reivindicar(atividadeId, DATA, col, Date.now());
    expect(r).toBe(true);
  });

  it("registrarTentativa: incrementa a cada chamada", async () => {
    const { repo, atividadeId } = await montarRepo();
    await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    const col: ColunaAviso = "aviso_descumprimento_em";

    expect(await repo.registrarTentativa(atividadeId, DATA, col)).toBe(1);
    expect(await repo.registrarTentativa(atividadeId, DATA, col)).toBe(2);
    expect(await repo.registrarTentativa(atividadeId, DATA, col)).toBe(3);
  });

  it("atualizarOcorrencia: muda estado e detectadoComAtraso", async () => {
    const { repo, atividadeId } = await montarRepo();
    await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    await repo.atualizarOcorrencia(atividadeId, DATA, {
      estado: "descumprida",
      detectadoComAtraso: true,
    });
    const o = await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    expect(o.estado).toBe("descumprida");
    expect(o.detectadoComAtraso).toBe(true);
  });

  it("listarAtividades: retorna apenas não arquivadas com fuso do usuário", async () => {
    const { repo, atividadeId, db } = await montarRepo();

    // Arquiva a atividade existente
    await db.$client.prepare("UPDATE atividades SET arquivada = 1 WHERE id = ?").run(atividadeId);

    const lista = await repo.listarAtividades();
    expect(lista.find((a) => a.id === atividadeId)).toBeUndefined();
  });

  it("listarAtividades: inclui fuso do usuário na atividade", async () => {
    const { repo, atividadeId } = await montarRepo();
    const lista = await repo.listarAtividades();
    const a = lista.find((x) => x.id === atividadeId);
    expect(a?.fuso).toBe(BELEM);
  });
});
