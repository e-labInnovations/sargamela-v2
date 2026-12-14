import type { Field, NumberField } from 'payload'

import { LIVE_DEFAULTS, LIVE_LIMITS } from '@/live/config'

const seconds = (
  name: keyof typeof LIVE_DEFAULTS.slideSeconds,
  label: string,
): NumberField => ({
  name,
  label,
  type: 'number',
  required: true,
  defaultValue: LIVE_DEFAULTS.slideSeconds[name],
  min: LIVE_LIMITS.slideSeconds.min,
  max: LIVE_LIMITS.slideSeconds.max,
  admin: { width: '20%' },
})

const show = (name: keyof typeof LIVE_DEFAULTS.showSlides, label: string): Field => ({
  name,
  label,
  type: 'checkbox',
  defaultValue: LIVE_DEFAULTS.showSlides[name],
  admin: { width: '20%' },
})

/** How the /live screen rotates for this event. Colours come from the Appearance tab. */
export const liveScreenField: Field = {
  name: 'liveScreen',
  label: 'Live screen',
  type: 'group',
  admin: {
    description:
      'How the /live screen rotates. Colours follow this event’s theme.',
  },
  fields: [
    {
      name: 'showSlides',
      label: 'Slides to show',
      type: 'group',
      fields: [
        {
          type: 'row',
          fields: [
            show('intro', 'Intro'),
            show('flash', 'Flash news'),
            show('scoreboard', 'Scoreboard'),
            show('tables', 'Results grids'),
            show('ad', 'Ad'),
          ],
        },
      ],
    },
    {
      name: 'slideSeconds',
      label: 'Seconds per slide',
      type: 'group',
      fields: [
        {
          type: 'row',
          fields: [
            seconds('intro', 'Intro'),
            seconds('flash', 'Flash news'),
            seconds('scoreboard', 'Scoreboard'),
            seconds('table', 'Results grid page'),
            seconds('ad', 'Ad'),
          ],
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'itemsPerPage',
          label: 'Items per results grid page',
          type: 'number',
          required: true,
          defaultValue: LIVE_DEFAULTS.itemsPerPage,
          min: LIVE_LIMITS.itemsPerPage.min,
          max: LIVE_LIMITS.itemsPerPage.max,
          admin: {
            width: '34%',
            description: 'Categories with more items are split over several pages.',
          },
        },
        {
          name: 'announceResults',
          label: 'Announce new results',
          type: 'checkbox',
          defaultValue: LIVE_DEFAULTS.announceResults,
          admin: {
            width: '33%',
            description: 'Full-screen card when an item gets its first place.',
          },
        },
        {
          name: 'announceSeconds',
          label: 'Announcement seconds',
          type: 'number',
          required: true,
          defaultValue: LIVE_DEFAULTS.announceSeconds,
          min: LIVE_LIMITS.announceSeconds.min,
          max: LIVE_LIMITS.announceSeconds.max,
          admin: { width: '33%' },
        },
      ],
    },
  ],
}
