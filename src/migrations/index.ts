import * as migration_20261213_214730_initial from './20261213_214730_initial';

export const migrations = [
  {
    up: migration_20261213_214730_initial.up,
    down: migration_20261213_214730_initial.down,
    name: '20261213_214730_initial'
  },
];
