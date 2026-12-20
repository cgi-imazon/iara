// Substituto do expo-sqlite para os testes: mesma API assíncrona, implementada
// sobre o node:sqlite embutido do Node 24 (em memória).
import { DatabaseSync } from 'node:sqlite';

const bancos = new Map<string, DatabaseSync>();

export function openDatabaseSync(nome: string) {
  if (!bancos.has(nome)) {
    bancos.set(nome, new DatabaseSync(':memory:'));
  }
  const db = bancos.get(nome)!;
  const normalizar = (params: unknown[]) =>
    (params.length === 1 && Array.isArray(params[0]) ? params[0] : params).map((p) =>
      p === undefined ? null : p
    );
  return {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    runAsync: async (sql: string, ...params: unknown[]) => {
      db.prepare(sql).run(...(normalizar(params) as never[]));
    },
    getAllAsync: async (sql: string, ...params: unknown[]) =>
      db.prepare(sql).all(...(normalizar(params) as never[])),
    getFirstAsync: async (sql: string, ...params: unknown[]) => {
      const linhas = db.prepare(sql).all(...(normalizar(params) as never[]));
      return linhas[0] ?? null;
    },
  };
}

export function __limparBancos() {
  bancos.clear();
}
