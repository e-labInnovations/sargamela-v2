import * as migration_20261214_030502_initial from './20261214_030502_initial';

export const migrations = [
  {
    up: migration_20261214_030502_initial.up,
    down: migration_20261214_030502_initial.down,
    name: '20261214_030502_initial'
  },
];
