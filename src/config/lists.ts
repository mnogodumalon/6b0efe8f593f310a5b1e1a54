/**
 * lists — the plan's LIST pages as data (public-page-design, shape `list`), generated from plan +
 * structure (`orchestrator/lists.py`): the one entity a page shows, the columns it may show (the grant
 * projects exactly these), its choice, text and place fields. Its hook runs `usePublicList` with it.
 */
import type { ListSpec } from '@/lib/journey/usePublicList';

/** slug → the page's list pattern. Empty when the plan has no such page. */
export const LISTS: Record<string, ListSpec> = {};
