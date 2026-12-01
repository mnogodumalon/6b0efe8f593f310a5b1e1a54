import type { Helferanmeldungen, Schichten } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { usePermissions } from '@/lib/permissions';
import { displayNameOf } from '@/lib/journey/rules';

export interface HelferanmeldungenDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Helferanmeldungen;
  /** N:1-Ziel „Schichten": volle Liste (Hook-Array) — der Block löst Name + Schlüsselfelder selbst auf. */
  schichtenList: Schichten[];
  /** Klick auf die Schichten-Relation → overlay.push auf dessen Detail. */
  onOpenSchichten?: (record: Schichten) => void;
  /** N:1-Ziel „Helferanmeldungen": volle Liste (Hook-Array) — der Block löst Name + Schlüsselfelder selbst auf. */
  helferanmeldungenList: Helferanmeldungen[];
  /** Klick auf die Helferanmeldungen-Relation → overlay.push auf dessen Detail. */
  onOpenHelferanmeldungen?: (record: Helferanmeldungen) => void;
}

export function HelferanmeldungenDetails({
  record,
  schichtenList,
  onOpenSchichten,
  helferanmeldungenList,
  onOpenHelferanmeldungen,
}: HelferanmeldungenDetailsProps) {
  // attachments are a write to this record — read-only without the platform right
  const perms = usePermissions();
  const schichtTarget = schichtenList.find(r => r.record_id === extractRecordId(record.fields.schicht));
  const fruehere_anmeldungTarget = helferanmeldungenList.find(r => r.record_id === extractRecordId(record.fields.fruehere_anmeldung));
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('helferanmeldungen', 'vorname')} value={record.fields.vorname} format="text" />
        <RecordField label={fieldLabel('helferanmeldungen', 'nachname')} value={record.fields.nachname} format="text" />
        <RecordField label={fieldLabel('helferanmeldungen', 'handy')} value={record.fields.handy} format="text" />
        <RecordField label={fieldLabel('helferanmeldungen', 'email')} value={record.fields.email} format="email" />
        <RecordField label={fieldLabel('helferanmeldungen', 'parkplatz_benoetigt')} value={record.fields.parkplatz_benoetigt} format="bool" />
        <RecordField label={fieldLabel('helferanmeldungen', 'status')} value={record.fields.status} format="pill" />
        <RecordField label={fieldLabel('helferanmeldungen', 'eintragungsdatum')} value={record.fields.eintragungsdatum} format="datetime" />
        <RecordField label={fieldLabel('helferanmeldungen', 'client_kennung')} value={record.fields.client_kennung} format="text" />
      </RecordSection>

      {/* N:1 — verknüpfte Records: IMMER klickbar, nie eine Text-Sackgasse. */}
      <RecordSection title={t('relations')} cols={2}>
        <RecordRelation
          label={fieldLabel('helferanmeldungen', 'schicht')}
          name={schichtTarget ? (displayNameOf('schichten', schichtTarget.fields as Record<string, unknown>) || '—') : '—'}
          meta={undefined}
          onClick={schichtTarget && onOpenSchichten ? () => onOpenSchichten!(schichtTarget!) : undefined}
        />
        <RecordRelation
          label={fieldLabel('helferanmeldungen', 'fruehere_anmeldung')}
          name={fruehere_anmeldungTarget ? (displayNameOf('helferanmeldungen', fruehere_anmeldungTarget.fields as Record<string, unknown>) || '—') : '—'}
          meta={[fruehere_anmeldungTarget?.fields.handy, fruehere_anmeldungTarget?.fields.email].filter(Boolean).join(' · ') || undefined}
          onClick={fruehere_anmeldungTarget && onOpenHelferanmeldungen ? () => onOpenHelferanmeldungen!(fruehere_anmeldungTarget!) : undefined}
        />
      </RecordSection>

      <RecordAttachments appId={APP_IDS.HELFERANMELDUNGEN} recordId={record.record_id} readOnly={!perms.canWrite('helferanmeldungen')} />
    </>
  );
}
