/**
 * Tela "Rotinas" (US02) — criar, editar, arquivar atividades.
 */
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { atividadesApi, responsaveisApi } from "../api.js";
import type { Toast } from "../hooks/useToast.js";
import type { AtividadeItem, ResponsavelItem } from "../tipos.js";

const DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

interface Props {
  mostrarToast: (msg: string, tipo?: Toast["tipo"]) => void;
}

export function TelaRotinas({ mostrarToast }: Props) {
  const [atividades, setAtividades] = useState<AtividadeItem[]>([]);
  const [responsaveis, setResponsaveis] = useState<ResponsavelItem[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [editando, setEditando] = useState<AtividadeItem | null>(null);
  const [criando, setCriando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const [ats, resps] = await Promise.all([atividadesApi.listar(), responsaveisApi.listar()]);
      setAtividades(ats);
      setResponsaveis(resps.filter((r) => r.estado === "ativo"));
    } catch {
      mostrarToast("Erro ao carregar", "erro");
    } finally {
      setCarregando(false);
    }
  }, [mostrarToast]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function arquivar(id: string) {
    if (!confirm("Arquivar esta atividade?")) return;
    try {
      await atividadesApi.arquivar(id);
      setAtividades((prev) => prev.filter((a) => a.id !== id));
      mostrarToast("Atividade arquivada.", "sucesso");
    } catch {
      mostrarToast("Erro ao arquivar", "erro");
    }
  }

  if (carregando) return <div className="spinner" />;

  if (criando || editando) {
    return (
      <FormAtividade
        inicial={editando ?? undefined}
        responsaveis={responsaveis}
        onSalvar={async (dados) => {
          try {
            if (editando) {
              const atualizada = await atividadesApi.editar(editando.id, dados);
              setAtividades((prev) => prev.map((a) => (a.id === atualizada.id ? atualizada : a)));
              mostrarToast("Salva!", "sucesso");
            } else {
              const nova = await atividadesApi.criar(dados);
              setAtividades((prev) => [...prev, nova]);
              mostrarToast("Atividade criada!", "sucesso");
            }
            setCriando(false);
            setEditando(null);
          } catch {
            mostrarToast("Erro ao salvar", "erro");
          }
        }}
        onCancelar={() => {
          setCriando(false);
          setEditando(null);
        }}
      />
    );
  }

  return (
    <>
      <div className="flex-entre">
        <h1 className="titulo-pagina" style={{ margin: 0 }}>
          Rotinas
        </h1>
        <button type="button" className="btn btn-primario" onClick={() => setCriando(true)}>
          + Nova
        </button>
      </div>

      <div className="mt-2">
        {atividades.length === 0 && (
          <p className="texto-muted">Nenhuma atividade ainda. Crie a primeira!</p>
        )}
        {atividades.map((a) => (
          <div key={a.id} className="card">
            <div className="flex-entre">
              <div>
                <strong>{a.titulo}</strong>
                <div className="texto-muted">
                  {a.unicaEm
                    ? `Uma vez em ${a.unicaEm}`
                    : a.diasSemana.length === 7
                      ? "Todos os dias"
                      : a.diasSemana.map((d) => DIAS[d - 1]).join(", ")}
                  {" · "}até {a.horarioLimite}
                </div>
              </div>
              <div className="flex-linha">
                <button
                  type="button"
                  className="btn btn-contorno"
                  onClick={() => setEditando(a)}
                  aria-label={`Editar ${a.titulo}`}
                >
                  ✏️
                </button>
                <button
                  type="button"
                  className="btn btn-contorno"
                  onClick={() => void arquivar(a.id)}
                  aria-label={`Arquivar ${a.titulo}`}
                >
                  🗑
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

interface FormProps {
  inicial?: AtividadeItem;
  responsaveis: ResponsavelItem[];
  onSalvar: (dados: Omit<AtividadeItem, "id" | "desde" | "arquivada">) => Promise<void>;
  onCancelar: () => void;
}

function FormAtividade({ inicial, responsaveis, onSalvar, onCancelar }: FormProps) {
  const [titulo, setTitulo] = useState(inicial?.titulo ?? "");
  const [horario, setHorario] = useState(inicial?.horarioLimite ?? "08:00");
  const [diasSemana, setDiasSemana] = useState<number[]>(
    inicial?.diasSemana ?? [1, 2, 3, 4, 5, 6, 7],
  );
  const [unicaEm, setUnicaEm] = useState(inicial?.unicaEm ?? "");
  const [repeticao, setRepeticao] = useState<"dias" | "unica">(inicial?.unicaEm ? "unica" : "dias");
  const [avisaCumprimento, setAvisaCumprimento] = useState(inicial?.avisaCumprimento ?? false);
  const [responsavelId, setResponsavelId] = useState(inicial?.responsavelId ?? "");
  const [salvando, setSalvando] = useState(false);

  function toggleDia(d: number) {
    setDiasSemana((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  }

  async function aoSubmeter(e: React.FormEvent) {
    e.preventDefault();
    if (!titulo.trim()) return;
    if (repeticao === "dias" && diasSemana.length === 0) return;

    setSalvando(true);
    await onSalvar({
      titulo: titulo.trim(),
      horarioLimite: horario,
      diasSemana: repeticao === "dias" ? diasSemana : [],
      unicaEm: repeticao === "unica" ? unicaEm || undefined : undefined,
      avisaCumprimento,
      responsavelId: responsavelId || undefined,
    });
    setSalvando(false);
  }

  return (
    <>
      <div className="flex-entre">
        <h1 className="titulo-pagina" style={{ margin: 0 }}>
          {inicial ? "Editar" : "Nova atividade"}
        </h1>
        <button type="button" className="btn btn-contorno" onClick={onCancelar}>
          Cancelar
        </button>
      </div>

      <form onSubmit={(e) => void aoSubmeter(e)} className="mt-2">
        <div className="campo">
          <label htmlFor="titulo">Título *</label>
          <input
            id="titulo"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="ex.: Tomar o remédio"
            required
            maxLength={120}
          />
        </div>

        <div className="campo">
          <label htmlFor="horario">Horário limite *</label>
          <input
            id="horario"
            type="time"
            value={horario}
            onChange={(e) => setHorario(e.target.value)}
            required
          />
        </div>

        <div className="campo">
          <p style={{ margin: "0 0 0.4rem", fontWeight: 600 }}>Repetição</p>
          <div className="flex-linha">
            <label>
              <input
                type="radio"
                name="rep"
                checked={repeticao === "dias"}
                onChange={() => setRepeticao("dias")}
                style={{ width: "auto", marginRight: "0.4rem" }}
              />
              Por dias da semana
            </label>
            <label>
              <input
                type="radio"
                name="rep"
                checked={repeticao === "unica"}
                onChange={() => setRepeticao("unica")}
                style={{ width: "auto", marginRight: "0.4rem" }}
              />
              Única
            </label>
          </div>
        </div>

        {repeticao === "dias" && (
          <div className="campo">
            <p style={{ margin: "0 0 0.4rem", fontWeight: 600 }}>Dias</p>
            <div className="flex-linha" style={{ flexWrap: "wrap" }}>
              {DIAS.map((nome, i) => {
                const d = i + 1;
                const ativo = diasSemana.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleDia(d)}
                    className={`btn ${ativo ? "btn-primario" : "btn-contorno"}`}
                    style={{ padding: "0.3rem 0.6rem", fontSize: "0.8rem" }}
                    aria-pressed={ativo}
                  >
                    {nome}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {repeticao === "unica" && (
          <div className="campo">
            <label htmlFor="unicaEm">Data</label>
            <input
              id="unicaEm"
              type="date"
              value={unicaEm}
              onChange={(e) => setUnicaEm(e.target.value)}
              required
            />
          </div>
        )}

        {responsaveis.length > 0 && (
          <div className="campo">
            <label htmlFor="responsavel">Responsável</label>
            <select
              id="responsavel"
              value={responsavelId}
              onChange={(e) => setResponsavelId(e.target.value)}
            >
              <option value="">Nenhum</option>
              {responsaveis.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nome ?? r.chatTelegram ?? r.id}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="campo">
          <label className="flex-linha">
            <input
              type="checkbox"
              checked={avisaCumprimento}
              onChange={(e) => setAvisaCumprimento(e.target.checked)}
              style={{ width: "auto", marginRight: "0.4rem" }}
            />
            Avisar responsável ao cumprir
          </label>
        </div>

        <button type="submit" className="btn btn-primario btn-bloco mt-2" disabled={salvando}>
          {salvando ? "Salvando…" : "Salvar"}
        </button>
      </form>
    </>
  );
}
