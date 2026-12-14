import * as migration_20261214_030502_initial from './20261214_030502_initial';
import * as migration_20261214_052616_add_event_description from './20261214_052616_add_event_description';
import * as migration_20261214_055145_live_screen_settings from './20261214_055145_live_screen_settings';

export const migrations = [
  {
    up: migration_20261214_030502_initial.up,
    down: migration_20261214_030502_initial.down,
    name: '20261214_030502_initial',
  },
  {
    up: migration_20261214_052616_add_event_description.up,
    down: migration_20261214_052616_add_event_description.down,
    name: '20261214_052616_add_event_description',
  },
  {
    up: migration_20261214_055145_live_screen_settings.up,
    down: migration_20261214_055145_live_screen_settings.down,
    name: '20261214_055145_live_screen_settings'
  },
];
