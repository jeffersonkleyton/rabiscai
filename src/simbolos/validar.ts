import { todos } from './indice.ts';

let ids: Set<string>;

export function iconeValido(id: unknown): id is string {
  ids ??= new Set(todos.split(' '));
  return typeof id === 'string' && ids.has(id);
}
