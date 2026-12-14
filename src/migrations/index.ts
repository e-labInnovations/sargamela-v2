import * as migration_20261214_030502_initial from './20261214_030502_initial';
import * as migration_20261214_052616_add_event_description from './20261214_052616_add_event_description';

export const migrations = [
  {
    up: migration_20261214_030502_initial.up,
    down: migration_20261214_030502_initial.down,
    name: '20261214_030502_initial',
  },
  {
    up: migration_20261214_052616_add_event_description.up,
    down: migration_20261214_052616_add_event_description.down,
    name: '20261214_052616_add_event_description'
  },
];
