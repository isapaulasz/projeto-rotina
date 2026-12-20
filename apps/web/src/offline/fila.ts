/**
 * Fila offline com IndexedDB (US03 — exceção sem internet).
 * Registros feitos sem rede ficam aqui e são sincronizados ao reconectar.
 */
import { type IDBPDatabase, openDB } from "idb";

export interface RegistroPendente {
  id?: number; // auto-incrementado pelo IDB
  atividadeId: string;
  data: string;
  registradoEm: number;
  foto?: string;
  tentativas: number;
  ultimaTentativa?: number;
}

const DB_NAME = "rotina-offline";
const STORE = "registros";
const VERSION = 1;

async function abrirDb(): Promise<IDBPDatabase> {
  return openDB(DB_NAME, VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      }
    },
  });
}

export async function enfileirar(r: Omit<RegistroPendente, "id" | "tentativas">): Promise<void> {
  const db = await abrirDb();
  await db.add(STORE, { ...r, tentativas: 0 });
}

export async function listarPendentes(): Promise<RegistroPendente[]> {
  const db = await abrirDb();
  return db.getAll(STORE) as Promise<RegistroPendente[]>;
}

export async function remover(id: number): Promise<void> {
  const db = await abrirDb();
  await db.delete(STORE, id);
}

export async function incrementarTentativas(id: number): Promise<void> {
  const db = await abrirDb();
  const tx = db.transaction(STORE, "readwrite");
  const r = (await tx.store.get(id)) as RegistroPendente | undefined;
  if (r) {
    r.tentativas++;
    r.ultimaTentativa = Date.now();
    await tx.store.put(r);
  }
  await tx.done;
}
