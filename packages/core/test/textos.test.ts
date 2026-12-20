import { describe, expect, it } from "vitest";
import {
  dataLocal,
  relogioFixo,
  relogioReal,
  textoCumprimento,
  textoCumprimentoAtrasado,
  textoDescumprimentoResponsavel,
  textoDescumprimentoUsuario,
  textoFalhaEntrega,
  textoLembrete,
} from "../src";

describe("textos", () => {
  it("mensagens do Telegram", () => {
    expect(textoLembrete("Tomar o remédio", "08:00")).toBe("Tomar o remédio até 08:00");
    expect(textoDescumprimentoResponsavel("Maria", "Tomar o remédio", "08:00", false)).toBe(
      "Maria não registrou Tomar o remédio (prazo 08:00)",
    );
    expect(textoDescumprimentoResponsavel("Maria", "X", "08:00", true)).toContain(
      "detectado com atraso",
    );
    expect(textoDescumprimentoUsuario("Ana", "X")).toContain("Ana");
    expect(textoCumprimento("Maria", "X", "07:52")).toBe("Maria cumpriu X às 07:52");
    expect(textoCumprimentoAtrasado("Maria", "X", "08:40")).toContain("com atraso");
    expect(textoFalhaEntrega("Ana")).toContain("não pôde");
  });
});

describe("relógio", () => {
  it("fixo avança e vai; real devolve número", () => {
    const r = relogioFixo(1000);
    r.avancar(500);
    expect(r()).toBe(1500);
    r.ir(0);
    expect(r()).toBe(0);
    expect(typeof relogioReal()).toBe("number");
  });
  it("dataLocal respeita o fuso na virada do dia", () => {
    const t = Date.UTC(2026, 11, 20, 2, 30); // 02:30Z = 23:30 em Belém do dia 19
    expect(dataLocal(t, "America/Belem")).toBe("2026-12-19");
    expect(dataLocal(t, "UTC")).toBe("2026-12-20");
  });
});
