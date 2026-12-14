import * as migration_20261214_023709_initial from './20261214_023709_initial';

export const migrations = [
  {
    up: migration_20261214_023709_initial.up,
    down: migration_20261214_023709_initial.down,
    name: '20261214_023709_initial'
  },
];
