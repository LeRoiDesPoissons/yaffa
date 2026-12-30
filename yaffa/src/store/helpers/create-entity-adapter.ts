import { createSelector } from './create-selector';

export interface EntityState<T, Id extends string | number = string> {
  ids: Id[];
  entities: Record<Id, T>;
}

export interface EntityAdapterOptions<T, Id extends string | number = string> {
  /** Extracts the unique ID from an entity (defaults to `(e: any) => e.id`). */
  selectId?: (entity: T) => Id;
  /** Optional comparator to keep `ids` sorted (e.g. `(a, b) => a.name.localeCompare(b.name)`). */
  sortComparer?: (a: T, b: T) => number;
}

/**
 * Creates a normalized entity adapter (`{ ids, entities }`) with immutable CRUD helpers
 * and selectors (NgRx / Redux Toolkit style).
 */
export function createEntityAdapter<T, Id extends string | number = string>(
  options: EntityAdapterOptions<T, Id> = {}
) {
  const selectId: (entity: T) => Id =
    options.selectId ?? ((entity: T) => (entity as unknown as { id: Id }).id);
  const sortComparer = options.sortComparer;

  const sortIds = (ids: Id[], entities: Record<Id, T>): Id[] => {
    if (!sortComparer) return ids;
    return [...ids].sort((a, b) => sortComparer(entities[a], entities[b]));
  };

  function getInitialState(): EntityState<T, Id>;
  function getInitialState<Extra extends Record<string, unknown>>(
    extra: Extra
  ): EntityState<T, Id> & Extra;
  function getInitialState<Extra extends Record<string, unknown>>(
    extra?: Extra
  ): EntityState<T, Id> & Partial<Extra> {
    return {
      ids: [],
      entities: {} as Record<Id, T>,
      ...(extra ?? {}),
    } as unknown as EntityState<T, Id> & Partial<Extra>;
  }

const FORBIDDEN_ENTITY_IDS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafeEntityId(id: string | number): boolean {
  return !FORBIDDEN_ENTITY_IDS.has(String(id));
}

  function addOne<S extends EntityState<T, Id>>(state: S, entity: T): S {
    const id = selectId(entity);
    if (!isSafeEntityId(id) || Object.prototype.hasOwnProperty.call(state.entities, id)) return state;
    const entities = { ...state.entities, [id]: entity };
    const ids = sortIds([...state.ids, id], entities);
    return { ...state, ids, entities };
  }

  function addMany<S extends EntityState<T, Id>>(state: S, items: T[]): S {
    if (items.length === 0) return state;
    const entities = { ...state.entities };
    const newIds: Id[] = [];
    for (const item of items) {
      const id = selectId(item);
      if (isSafeEntityId(id) && !Object.prototype.hasOwnProperty.call(entities, id)) {
        entities[id] = item;
        newIds.push(id);
      }
    }
    if (newIds.length === 0) return state;
    return { ...state, ids: sortIds([...state.ids, ...newIds], entities), entities };
  }

  function upsertMany<S extends EntityState<T, Id>>(state: S, items: T[]): S {
    if (items.length === 0) return state;
    const entities = { ...state.entities };
    const addedIds: Id[] = [];
    for (const item of items) {
      const id = selectId(item);
      if (!isSafeEntityId(id)) continue;
      if (!Object.prototype.hasOwnProperty.call(entities, id)) {
        addedIds.push(id);
      }
      entities[id] = item;
    }
    return { ...state, ids: sortIds([...state.ids, ...addedIds], entities), entities };
  }

  function updateMany<S extends EntityState<T, Id>>(
    state: S,
    updates: Array<{ id: Id; changes: Partial<T> }>
  ): S {
    if (updates.length === 0) return state;
    let changed = false;
    const entities = { ...state.entities };
    for (const update of updates) {
      if (!isSafeEntityId(update.id) || !Object.prototype.hasOwnProperty.call(entities, update.id)) continue;
      entities[update.id] = { ...entities[update.id], ...update.changes };
      changed = true;
    }
    if (!changed) return state;
    return { ...state, ids: sortIds(state.ids, entities), entities };
  }

  function removeMany<S extends EntityState<T, Id>>(state: S, idsToRemove: Id[]): S {
    if (idsToRemove.length === 0) return state;
    const toRemove = new Set(idsToRemove);
    let changed = false;
    const entities = { ...state.entities };
    for (const id of toRemove) {
      if (isSafeEntityId(id) && Object.prototype.hasOwnProperty.call(entities, id)) {
        delete entities[id];
        changed = true;
      }
    }
    if (!changed) return state;
    return { ...state, ids: state.ids.filter(id => !toRemove.has(id)), entities };
  }

  function upsertOne<S extends EntityState<T, Id>>(state: S, entity: T): S {
    const id = selectId(entity);
    if (!isSafeEntityId(id)) return state;
    const exists = Object.prototype.hasOwnProperty.call(state.entities, id);
    const entities = { ...state.entities, [id]: entity };
    const ids = sortIds(exists ? state.ids : [...state.ids, id], entities);
    return { ...state, ids, entities };
  }

  function updateOne<S extends EntityState<T, Id>>(
    state: S,
    update: { id: Id; changes: Partial<T> }
  ): S {
    if (!isSafeEntityId(update.id) || !Object.prototype.hasOwnProperty.call(state.entities, update.id)) return state;
    const existing = state.entities[update.id];
    const updated = { ...existing, ...update.changes };
    const entities = { ...state.entities, [update.id]: updated };
    const ids = sortIds(state.ids, entities);
    return { ...state, ids, entities };
  }

  function removeOne<S extends EntityState<T, Id>>(state: S, id: Id): S {
    if (!isSafeEntityId(id) || !Object.prototype.hasOwnProperty.call(state.entities, id)) return state;
    const entities = { ...state.entities };
    delete entities[id];
    const ids = state.ids.filter(existingId => existingId !== id);
    return { ...state, ids, entities };
  }

  function setAll<S extends EntityState<T, Id>>(state: S, items: T[]): S {
    const entities = {} as Record<Id, T>;
    const ids: Id[] = [];
    for (const item of items) {
      const id = selectId(item);
      if (!isSafeEntityId(id)) continue;
      if (!Object.prototype.hasOwnProperty.call(entities, id)) {
        ids.push(id);
      }
      entities[id] = item;
    }
    return { ...state, ids: sortIds(ids, entities), entities };
  }

  function removeAll<S extends EntityState<T, Id>>(state: S): S {
    if (state.ids.length === 0) return state;
    return { ...state, ids: [], entities: {} as Record<Id, T> };
  }

  function getSelectors<Root = EntityState<T, Id>>(
    selectSlice: (root: Root) => EntityState<T, Id> = (r => r as unknown as EntityState<T, Id>)
  ) {
    const selectIds = (root: Root) => selectSlice(root).ids;
    const selectEntities = (root: Root) => selectSlice(root).entities;
    const selectAll = createSelector(selectIds, selectEntities, (ids, entities) =>
      ids.map(id => entities[id])
    );
    return {
      selectIds,
      selectEntities,
      selectAll,
      selectTotal: (root: Root) => selectSlice(root).ids.length,
      selectById: (id: Id) => (root: Root): T | undefined => {
        const entities = selectSlice(root).entities;
        return Object.prototype.hasOwnProperty.call(entities, id) ? entities[id] : undefined;
      },
    };
  }

  return {
    getInitialState,
    addOne,
    addMany,
    upsertOne,
    upsertMany,
    updateOne,
    updateMany,
    removeOne,
    removeMany,
    setAll,
    removeAll,
    getSelectors,
  };
}
