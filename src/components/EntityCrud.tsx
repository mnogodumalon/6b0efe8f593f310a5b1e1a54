/**
 * EntityCrud — pre-generated CRUD + overlay plumbing for the dashboard.
 * Compose it; NEVER re-roll dialog state, submit handlers, an overlay stack
 * or a RecordOverlayHost in the page — this file owns all of it.
 *
 * API at a glance:
 *   const data = useDashboardData();
 *   const crud = useEntityCrud(data, {
 *     // optional — the ONE semantic slot on the overlay: the record's next
 *     // workflow step. Return undefined for types without one.
 *     footer: (top) => top.type === 'schichten'
 *       ? { label: …, onClick: () => … }
 *       : undefined,
 *   });
 *
 *   `top.type` is the SAME camelCase key as `crud.<entity>` — one spelling
 *   per entity, everywhere in this API.
 *   …
 *   crud.schichten.openCreate({ …defaults })   // create dialog, prefilled — defaults are
 *                                       // shape-tolerant: bare lookup keys / record ids are fine
 *   crud.schichten.openEdit(record)            // edit dialog (recordId + defaults wired)
 *   crud.schichten.openDetail(record)          // record overlay — pass the RAW record,
 *                                       // enrichment is resolved inside
 *   crud.overlay                         // RecordOverlayStack<OverlayItem> for drills:
 *                                       // push / pop / replace / close
 *   crud.enriched.schichten              // the display-ready array for EVERY entity —
 *                                       // Enriched* where relations exist, the raw array
 *                                       // otherwise. Reuse these; never call enrich*()
 *                                       // in the page, and never guess which entity has
 *                                       // one: they all do.
 *   {crud.surfaces}                      // render ONCE at the end of the page JSX:
 *                                       // all entity dialogs + the overlay host
 *
 * Built in (do NOT re-implement): optimistic update + Rückgängig counter-write
 * on edit, fetchAll-on-error, edit-from-overlay, and per-entity overlay bodies
 * (RecordHeader + <{Entity}Details> with every relation reachable and the
 * contextual "+" prefilled; list-field back-references additionally get a
 * "choose existing" picker that links an EXISTING record — built in, do not
 * re-roll). Drag writes (onEventDrop/onCardMove) stay YOURS:
 * optimistic setter first, PATCH in background, undoToast with counter-write.
 *
 * Overlay content per entity (the host renders these — you never compose
 * Details blocks yourself):
 *   schichten: schichtart, beginn, ende, benoetigte_helfer, parkplaetze, beschreibung  ·  ← helferanmeldungen (list + contextual +)
 *   helferanmeldungen: schicht, vorname, nachname, handy, email, parkplatz_benoetigt, status, eintragungsdatum, …  ·  → schichten · → helferanmeldungen
 */
import { useState, useMemo, type ReactNode } from 'react';
import type { Schichten, Helferanmeldungen } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { enrichHelferanmeldungen } from '@/lib/enrich';
import type { EnrichedHelferanmeldungen } from '@/types/enriched';
import { useDashboardData } from '@/hooks/useDashboardData';
import {
  useRecordOverlayStack, RecordOverlayHost, RecordHeader,
  type RecordOverlayStack,
} from '@/components/widgets/RecordView';
import { SchichtenDialog, type SchichtenDialogDefaults } from '@/components/dialogs/SchichtenDialog';
import { SchichtenDetails } from '@/components/details/SchichtenDetails';
import { HelferanmeldungenDialog, type HelferanmeldungenDialogDefaults } from '@/components/dialogs/HelferanmeldungenDialog';
import { HelferanmeldungenDetails } from '@/components/details/HelferanmeldungenDetails';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { t, appLabel } from '@/i18n';
import { undoToast } from '@/lib/polish';
import { usePermissions } from '@/lib/permissions';
import { toast } from 'sonner';
import { syncDoorsAfterWrite } from '@/lib/publicDoors';
import { displayNameOf, displayPart } from '@/lib/journey/rules';
import { formatDate } from '@/lib/formatters';

// The overlay union — one branch per entity, `record` typed the way the data
// flows: Enriched* where enrichment exists, the raw record type otherwise.
// The host resolves enrichment itself; pages pass raw records everywhere.
export type OverlayItem =
  | { type: 'schichten'; record: Schichten }
  | { type: 'helferanmeldungen'; record: EnrichedHelferanmeldungen };

/** The useDashboardData() return — pass it in, never re-fetch inside. */
export type EntityCrudData = ReturnType<typeof useDashboardData>;

export interface EntityCrudOptions {
  /** Per-type overlay footer — the record's next workflow step. */
  /** The action may return a sentence — the reason the step was NOT taken; the overlay shows it under the button. */
  footer?: (top: OverlayItem) => ReactNode | { label: ReactNode; onClick: () => void | string | Promise<void | string> } | undefined;
  placement?: 'side' | 'center';
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export interface EntityCrudApi<TRecord, TDefaults> {
  /** Open the create dialog, optionally prefilled (shape-tolerant defaults). */
  openCreate: (defaults?: TDefaults) => void;
  /** Open the edit dialog for a record (recordId + defaults are wired). */
  openEdit: (record: TRecord) => void;
  /** Open the record overlay (raw record is fine — enrichment resolved inside). */
  openDetail: (record: TRecord) => void;
  /** May the signed-in user create/change records of this list? (the
   *  platform's rights — show a „+ Neu“ only when true; openCreate/openEdit
   *  refuse with a notice otherwise). */
  canWrite: boolean;
}

export interface EntityCrud {
  /** The overlay stack for drills: push / pop / replace / close. */
  overlay: RecordOverlayStack<OverlayItem>;
  /** Render ONCE at the end of the page JSX — all dialogs + the overlay host. */
  surfaces: ReactNode;
  schichten: EntityCrudApi<Schichten, SchichtenDialogDefaults>;
  helferanmeldungen: EntityCrudApi<Helferanmeldungen, HelferanmeldungenDialogDefaults>;
  /** The display-ready array per entity: Enriched* where an enrich function
   *  exists, the raw array otherwise. One key per entity so no page has to
   *  know which is which. Reuse these; never re-enrich in the page. */
  enriched: { schichten: Schichten[]; helferanmeldungen: EnrichedHelferanmeldungen[] };
}

export function useEntityCrud(data: EntityCrudData, options?: EntityCrudOptions): EntityCrud {
  const overlay = useRecordOverlayStack<OverlayItem>();
  // the platform's rights of the signed-in user (lib/permissions.ts) — unknown = allowed
  const perms = usePermissions();
  const refuse = () => { toast.error(t('perm_denied_title'), { description: t('perm_denied_desc') }); };
  const [schichtenDialog, setSchichtenDialog] = useState<{ defaults?: SchichtenDialogDefaults; editing?: Schichten } | null>(null);
  const [helferanmeldungenDialog, setHelferanmeldungenDialog] = useState<{ defaults?: HelferanmeldungenDialogDefaults; editing?: Helferanmeldungen } | null>(null);
  const enrichedHelferanmeldungen = useMemo(() => enrichHelferanmeldungen(data.helferanmeldungen, { schichtenMap: data.schichtenMap, helferanmeldungenMap: data.helferanmeldungenMap }), [data.helferanmeldungen, data.schichtenMap, data.helferanmeldungenMap]);

  function detailSchichten(record: Schichten, push = false) {
    const item: OverlayItem = { type: 'schichten', record };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitSchichten(fields: Schichten['fields']) {
    const editing = schichtenDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setSchichten(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateSchichtenEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('schichten')} — ${t('crud_updated')}`, async () => {
        data.setSchichten(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateSchichtenEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('schichten', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createSchichtenEntry(fields);
      undoToast(`${appLabel('schichten')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('schichten', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  function detailHelferanmeldungen(record: Helferanmeldungen, push = false) {
    const rec = enrichedHelferanmeldungen.find(r => r.record_id === record.record_id);
    if (!rec) return;
    const item: OverlayItem = { type: 'helferanmeldungen', record: rec };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitHelferanmeldungen(fields: Helferanmeldungen['fields']) {
    const editing = helferanmeldungenDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setHelferanmeldungen(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateHelferanmeldungenEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('helferanmeldungen')} — ${t('crud_updated')}`, async () => {
        data.setHelferanmeldungen(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateHelferanmeldungenEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('helferanmeldungen', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createHelferanmeldungenEntry(fields);
      undoToast(`${appLabel('helferanmeldungen')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('helferanmeldungen', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  const surfaces = (
    <>
      <SchichtenDialog
        open={schichtenDialog !== null}
        onClose={() => setSchichtenDialog(null)}
        onSubmit={submitSchichten}
        defaultValues={schichtenDialog?.defaults}
        recordId={schichtenDialog?.editing?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['Schichten']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Schichten']}
      />
      <HelferanmeldungenDialog
        open={helferanmeldungenDialog !== null}
        onClose={() => setHelferanmeldungenDialog(null)}
        onSubmit={submitHelferanmeldungen}
        defaultValues={helferanmeldungenDialog?.defaults}
        recordId={helferanmeldungenDialog?.editing?.record_id}
        schichtenList={data.schichten}
        helferanmeldungenList={data.helferanmeldungen}
        enablePhotoScan={AI_PHOTO_SCAN['Helferanmeldungen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Helferanmeldungen']}
      />
      <RecordOverlayHost
        overlay={overlay}
        placement={options?.placement}
        size={options?.size}
        footer={options?.footer}
        render={(top) => {
          if (top.type === 'schichten') {
            return (
              <>
                <RecordHeader title={displayNameOf('schichten', top.record.fields as Record<string, unknown>) || appLabel('schichten')} subtitle={top.record.fields.beginn ? formatDate(top.record.fields.beginn) : undefined} />
                <SchichtenDetails
                  record={top.record}
                  helferanmeldungenList={data.helferanmeldungen}
                  onOpenHelferanmeldungen={(r) => detailHelferanmeldungen(r, true)}
                  onAddHelferanmeldungen={perms.canWrite('helferanmeldungen') ? () => setHelferanmeldungenDialog({ defaults: { schicht: createRecordUrl(APP_IDS.SCHICHTEN, top.record.record_id) } }) : undefined}
                />
              </>
            );
          }
          if (top.type === 'helferanmeldungen') {
            return (
              <>
                <RecordHeader title={displayNameOf('helferanmeldungen', top.record.fields as Record<string, unknown>) || appLabel('helferanmeldungen')} subtitle={top.record.fields.eintragungsdatum ? formatDate(top.record.fields.eintragungsdatum) : undefined} />
                <HelferanmeldungenDetails
                  record={top.record}
                  schichtenList={data.schichten}
                  onOpenSchichten={(r) => detailSchichten(r, true)}
                  helferanmeldungenList={data.helferanmeldungen}
                  onOpenHelferanmeldungen={(r) => detailHelferanmeldungen(r, true)}
                />
              </>
            );
          }
          return null;
        }}
        canEdit={(top) => {
          if (top.type === 'schichten') return perms.canWrite('schichten');
          if (top.type === 'helferanmeldungen') return perms.canWrite('helferanmeldungen');
          return true;
        }}
        onEdit={(top) => {
          overlay.close();
          if (top.type === 'schichten') setSchichtenDialog({ editing: top.record, defaults: top.record.fields });
          if (top.type === 'helferanmeldungen') setHelferanmeldungenDialog({ editing: top.record, defaults: top.record.fields });
        }}
      />
    </>
  );

  return {
    overlay,
    surfaces,
    schichten: {
      openCreate: (defaults?: SchichtenDialogDefaults) => (perms.canWrite('schichten') ? setSchichtenDialog({ defaults }) : refuse()),
      openEdit: (record: Schichten) => (perms.canWrite('schichten') ? setSchichtenDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Schichten) => detailSchichten(record, false),
      canWrite: perms.canWrite('schichten'),
    },
    helferanmeldungen: {
      openCreate: (defaults?: HelferanmeldungenDialogDefaults) => (perms.canWrite('helferanmeldungen') ? setHelferanmeldungenDialog({ defaults }) : refuse()),
      openEdit: (record: Helferanmeldungen) => (perms.canWrite('helferanmeldungen') ? setHelferanmeldungenDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Helferanmeldungen) => detailHelferanmeldungen(record, false),
      canWrite: perms.canWrite('helferanmeldungen'),
    },
    enriched: { schichten: data.schichten, helferanmeldungen: enrichedHelferanmeldungen },
  };
}
