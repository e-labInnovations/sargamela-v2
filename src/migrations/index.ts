import * as migration_20261213_153548_baseline from './20261213_153548_baseline';
import * as migration_20261213_160145_tenancy from './20261213_160145_tenancy';

export const migrations = [
  {
    up: migration_20261213_153548_baseline.up,
    down: migration_20261213_153548_baseline.down,
    name: '20261213_153548_baseline',
  },
  {
    up: migration_20261213_160145_tenancy.up,
    down: migration_20261213_160145_tenancy.down,
    name: '20261213_160145_tenancy'
  },
];
