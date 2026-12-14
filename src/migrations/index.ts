import * as migration_20261214_003042_initial from './20261214_003042_initial';

export const migrations = [
  {
    up: migration_20261214_003042_initial.up,
    down: migration_20261214_003042_initial.down,
    name: '20261214_003042_initial'
  },
];
