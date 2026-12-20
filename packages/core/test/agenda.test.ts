import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import {
  type Atividade,
  type ContextoAviso,
  MIN,
  type Notificador,
  RepositorioMemoria,
  prazoEm,
  previstaEm,
  registrarCumprimento,
  relogioFixo,
  verificarVencidas,
} from "../src";

const BELEM = "America/Belem";
const em = (iso: string, zone = BELEM) => DateTime.fromISO(iso, { zone }).toMillis();

function atividade(p: Partial<Atividade> = {}): Atividade {
  return {
    id: "a1",
    usuarioId: "u1",
    titulo: "Tomar o remédio",
    horarioLimite: "08:00",
    diasSemana: [1, 2, 3, 4, 5, 6, 7],
    avisaCumprimento: false,
    responsavelId: "r1",
    desde: "2026-12-19",
    arquivada: false,
    fuso: BELEM,
    ...p,
  };
}

function espiao(falhas: Partial<Record<keyof Notificador, number>> = {}) {
  const log: string[] = [];
  const restante = { ...falhas };
  const chamar = async (tipo: keyof Notificador, c: ContextoAviso) => {
    log.push(`${tipo}:${c.data}${c.atrasado ? ":atrasado" : ""}`);
    if ((restante[tipo] ?? 0) > 0) {
      restante[tipo] = (restante[tipo] ?? 0) - 1;
      throw new Error("bot bloqueado");
    }
  };
  const n: Notificador = {
    enviarLembrete: (c) => chamar("enviarLembrete", c),
    enviarDescumprimento: (c) => chamar("enviarDescumprimento", c),
    enviarFalhaEntrega: (c) => chamar("enviarFalhaEntrega", c),
  };
  return { log, n };
}

function montar(a: Atividade[] = [atividade()]) {
  const repo = new RepositorioMemoria();
  repo.atividades = a;
  return repo;
}

describe("repetição e fuso", () => {
  it("ignora dias não previstos", () => {
    const a = atividade({ diasSemana: [1] }); // segunda
    expect(previstaEm(a, "2026-12-21")).toBe(true); // segunda
    expect(previstaEm(a, "2026-12-22")).toBe(false);
  });
  it("não cobra dias anteriores ao cadastro nem atividades arquivadas", () => {
    expect(previstaEm(atividade({ desde: "2026-12-20" }), "2026-12-19")).toBe(false);
    expect(previstaEm(atividade({ arquivada: true }), "2026-12-19")).toBe(false);
  });
  it("atividade única vale só na data", () => {
    const a = atividade({ unicaEm: "2026-12-25" });
    expect(previstaEm(a, "2026-12-25")).toBe(true);
    expect(previstaEm(a, "2026-12-26")).toBe(false);
  });
  it("horário de verão: o mesmo 08:00 muda em UTC entre cadastro e vencimento", () => {
    const a = atividade({ fuso: "America/New_York" });
    // Verão nos EUA começa em 8/mar/2026
    expect(prazoEm(a, "2026-03-07")).toBe(em("2026-03-07T13:00", "UTC"));
    expect(prazoEm(a, "2026-03-08")).toBe(em("2026-03-08T12:00", "UTC"));
  });
  it("rejeita horário inválido", () => {
    expect(() => prazoEm({ horarioLimite: "25:99", fuso: BELEM }, "2026-12-19")).toThrow();
  });
});

describe("registrarCumprimento", () => {
  const prazo = em("2026-12-19T08:00");
  const o = () => ({
    atividadeId: "a1",
    data: "2026-12-19",
    estado: "pendente" as const,
    detectadoComAtraso: false,
    tentativas: {},
  });
  it("exatamente no minuto do prazo conta como no prazo", () => {
    const r = registrarCumprimento(o(), prazo + 30_000, prazo);
    expect(r).toMatchObject({ ok: true, estado: "cumprida" });
  });
  it("depois do minuto é com atraso", () => {
    const r = registrarCumprimento(o(), prazo + MIN, prazo);
    expect(r).toMatchObject({ ok: true, estado: "cumprida_com_atraso" });
  });
  it("não duplica no mesmo dia", () => {
    const r1 = registrarCumprimento(o(), prazo - MIN, prazo);
    if (!r1.ok) throw new Error();
    expect(registrarCumprimento(r1.ocorrencia, prazo, prazo)).toEqual({
      ok: false,
      motivo: "ja_registrada",
    });
  });
});

describe("verificarVencidas", () => {
  it("lembrete 15 min antes, uma única vez", async () => {
    const repo = montar();
    const { log, n } = espiao();
    await verificarVencidas(repo, n, em("2026-12-19T07:44"));
    expect(log).toEqual([]);
    await verificarVencidas(repo, n, em("2026-12-19T07:45"));
    await verificarVencidas(repo, n, em("2026-12-19T07:46"));
    expect(log).toEqual(["enviarLembrete:2026-12-19"]);
  });

  it("não envia lembrete se já cumpriu", async () => {
    const repo = montar();
    const { log, n } = espiao();
    await repo.obterOuCriarOcorrencia("a1", "2026-12-19");
    await repo.atualizarOcorrencia("a1", "2026-12-19", { estado: "cumprida" });
    await verificarVencidas(repo, n, em("2026-12-19T07:50"));
    await verificarVencidas(repo, n, em("2026-12-19T08:05"));
    expect(log).toEqual([]);
  });

  it("descumprimento sai quando o minuto do prazo termina, marcado como descumprida", async () => {
    const repo = montar();
    const { log, n } = espiao();
    await verificarVencidas(repo, n, em("2026-12-19T08:00:30"));
    expect(log.filter((l) => l.startsWith("enviarDescumprimento"))).toEqual([]);
    await verificarVencidas(repo, n, em("2026-12-19T08:01:00"));
    expect(log.at(-1)).toBe("enviarDescumprimento:2026-12-19");
    const o = await repo.obterOuCriarOcorrencia("a1", "2026-12-19");
    expect(o.estado).toBe("descumprida");
    expect(o.detectadoComAtraso).toBe(false);
  });

  it("dois ciclos ao mesmo tempo: o aviso sai uma vez", async () => {
    const repo = montar();
    const { log, n } = espiao();
    const t = em("2026-12-19T08:01:10");
    await Promise.all([
      verificarVencidas(repo, n, t),
      verificarVencidas(repo, n, t),
      verificarVencidas(repo, n, t),
    ]);
    expect(log.filter((l) => l.startsWith("enviarDescumprimento"))).toHaveLength(1);
  });

  it("23:59 com o dia virando: aviso do dia anterior ainda sai, uma vez", async () => {
    const repo = montar([atividade({ horarioLimite: "23:59" })]);
    const { log, n } = espiao();
    await verificarVencidas(repo, n, em("2026-12-19T23:59:30"));
    await verificarVencidas(repo, n, em("2026-12-20T00:00:10"));
    await verificarVencidas(repo, n, em("2026-12-20T00:01:10"));
    expect(log.filter((l) => l.startsWith("enviarDescumprimento"))).toEqual([
      "enviarDescumprimento:2026-12-19",
    ]);
  });

  it("responsável bloqueou o bot: 3 tentativas, depois avisa o usuário e para", async () => {
    const repo = montar();
    const { log, n } = espiao({ enviarDescumprimento: 99 });
    const base = em("2026-12-19T08:01");
    for (let i = 0; i < 6; i++) await verificarVencidas(repo, n, base + i * MIN);
    expect(log.filter((l) => l.startsWith("enviarDescumprimento"))).toHaveLength(3);
    expect(log.filter((l) => l.startsWith("enviarFalhaEntrega"))).toHaveLength(1);
  });

  it("falha passageira: a próxima volta tenta de novo e entrega uma vez", async () => {
    const repo = montar();
    const { log, n } = espiao({ enviarDescumprimento: 1 });
    const base = em("2026-12-19T08:01");
    const r1 = await verificarVencidas(repo, n, base);
    const r2 = await verificarVencidas(repo, n, base + MIN);
    await verificarVencidas(repo, n, base + 2 * MIN);
    expect(r1.descumprimentos).toBe(0);
    expect(r2.descumprimentos).toBe(1);
    expect(log.filter((l) => l.startsWith("enviarDescumprimento"))).toHaveLength(2);
  });

  it("queda de 20 min com três vencimentos acumulados: cada um sai uma vez, detectado com atraso", async () => {
    const repo = montar([
      atividade({ id: "a1", horarioLimite: "08:00" }),
      atividade({ id: "a2", horarioLimite: "08:05", titulo: "Água" }),
      atividade({ id: "a3", horarioLimite: "08:10", titulo: "Vitamina" }),
    ]);
    const { log, n } = espiao();
    const relogio = relogioFixo(em("2026-12-19T07:50")); // programa cai aqui
    relogio.ir(em("2026-12-19T08:20")); // volta 30 min depois
    const r = await verificarVencidas(repo, n, relogio());
    await verificarVencidas(repo, n, relogio() + MIN);
    expect(r.descumprimentos).toBe(3);
    const desc = log.filter((l) => l.startsWith("enviarDescumprimento"));
    expect(desc).toHaveLength(3);
    expect(desc.every((l) => l.endsWith(":atrasado"))).toBe(true);
    expect((await repo.obterOuCriarOcorrencia("a1", "2026-12-19")).detectadoComAtraso).toBe(true);
  });

  it("sem responsável: marca descumprida mas ninguém é avisado", async () => {
    const repo = montar([atividade({ responsavelId: undefined })]);
    const { log, n } = espiao();
    await verificarVencidas(repo, n, em("2026-12-19T08:02"));
    expect(log).toEqual([]);
    expect((await repo.obterOuCriarOcorrencia("a1", "2026-12-19")).estado).toBe("descumprida");
  });

  it("não cobra dia anterior ao cadastro, dia não previsto nem arquivada", async () => {
    const repo = montar([
      atividade({ id: "x", desde: "2026-12-20" }),
      atividade({ id: "y", diasSemana: [1] }), // 19/12/2026 é sábado
      atividade({ id: "z", arquivada: true }),
    ]);
    const { log, n } = espiao();
    await verificarVencidas(repo, n, em("2026-12-19T08:10"));
    expect(log.filter((l) => l.includes("2026-12-19"))).toEqual([]);
  });
});
