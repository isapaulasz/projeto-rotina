/**
 * CLI do relatório do piloto.
 *
 *   pnpm --filter @rotina/server piloto
 *
 * Lê o banco indicado por DB_PATH e imprime as métricas das metas do MVP no
 * formato legível e em JSON.
 */
import "dotenv/config";
import { existsSync } from "node:fs";
import { getDb } from "../db/index.js";
import { calcularMetricas, extrairDados, formatarRelatorio } from "./relatorio.js";

/**
 * O servidor grava o banco relativo ao próprio diretório de trabalho: quando
 * sobe via `pnpm --filter @rotina/server dev` ou PM2, fica em
 * apps/server/dados; quando sobe da raiz, em dados/. Sem DB_PATH, o relatório
 * procura nos dois lugares.
 */
function resolverCaminho(): string {
  const candidatos = [
    process.env.DB_PATH,
    "dados/rotina.sqlite",
    "apps/server/dados/rotina.sqlite",
  ].filter((c): c is string => typeof c === "string" && c.length > 0);

  for (const caminho of candidatos) {
    if (existsSync(caminho)) return caminho;
  }
  return candidatos[0] ?? "dados/rotina.sqlite";
}

const db = getDb(resolverCaminho());
const dados = extrairDados(db);
const metricas = calcularMetricas(dados);

console.log(formatarRelatorio(metricas));
console.log();
console.log("JSON:");
console.log(JSON.stringify(metricas, null, 2));
