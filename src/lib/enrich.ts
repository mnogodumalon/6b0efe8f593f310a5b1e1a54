import type { EnrichedHelferanmeldungen } from '@/types/enriched';
import type { Helferanmeldungen, Schichten } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import { displayPart } from '@/lib/journey/rules';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolveDisplay(url: unknown, map: Map<string, any>, ...fields: string[]): string {
  if (!url) return '';
  const id = extractRecordId(url);
  if (!id) return '';
  const r = map.get(id);
  if (!r) return '';
  return fields.map(f => displayPart(r.fields[f])).filter(Boolean).join(' ').trim();
}

interface HelferanmeldungenMaps {
  schichtenMap: Map<string, Schichten>;
  helferanmeldungenMap: Map<string, Helferanmeldungen>;
}

export function enrichHelferanmeldungen(
  helferanmeldungen: Helferanmeldungen[],
  maps: HelferanmeldungenMaps
): EnrichedHelferanmeldungen[] {
  return helferanmeldungen.map(r => ({
    ...r,
    schichtName: resolveDisplay(r.fields.schicht, maps.schichtenMap, 'beschreibung'),
    fruehere_anmeldungName: resolveDisplay(r.fields.fruehere_anmeldung, maps.helferanmeldungenMap, 'vorname', 'nachname'),
  }));
}
