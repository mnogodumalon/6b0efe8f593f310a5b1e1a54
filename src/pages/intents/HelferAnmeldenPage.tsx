/**
 * Helfer anmelden — 4-Schritt-Wizard für das Orga-Team auf dem Festplatz.
 * Steps: 1) Schicht wählen → 2) Frühere Anmeldung (optional) → 3) E-Mail prüfen + Hinweis bei zweiter Schicht am Tag → 4) Prüfen & anlegen.
 * Reads: schichten, helferanmeldungen (Belegung, Parkplätze, gleicher Tag). Writes: helferanmeldungen (über useHelferAnmeldenFlow).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IconAlertTriangle, IconCar, IconUsers } from '@tabler/icons-react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import {
  fieldText,
  fieldLookup,
  fieldNumber,
  fieldDate,
  fieldRef,
  refFilter,
  combineFilters,
  useRecordCount,
  useLiveList,
} from '@/lib/journey';
import { useHelferAnmeldenFlow } from '@/lib/journey/flows/HelferAnmelden';
import { tx } from '@/i18n';

function dayOf(iso: string | null): string {
  if (!iso) return '';
  return format(parseISO(iso), 'yyyy-MM-dd');
}

export default function HelferAnmeldenPage() {
  const [step, setStep] = useState(1);

  const flow = useHelferAnmeldenFlow({
    steps: { schicht: 1, fruehere_anmeldung: 2, email: 3 },
    items: {
      schicht: r => {
        const start = fieldDate(r, 'beginn');
        const end = fieldDate(r, 'ende');
        const art = fieldLookup(r, 'schichtart')?.label ?? '';
        const when = start ? format(parseISO(start), 'dd.MM. HH:mm') : '';
        const until = end ? format(parseISO(end), 'HH:mm') : '';
        return {
          id: r.id,
          title: `${art} · ${when}${until ? ` – ${until}` : ''}`,
          subtitle: tx`${fieldNumber(r, 'benoetigte_helfer') ?? 0} Helfer gesucht · ${fieldNumber(r, 'parkplaetze') ?? 0} Parkplätze`,
        };
      },
      fruehere_anmeldung: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: fieldText(r, 'email'),
      }),
    },
    where: {
      fruehere_anmeldung: r => fieldLookup(r, 'status')?.key === 'fest_dabei',
    },
  });

  const form = flow.forms.helferanmeldungen;
  const schichtId = (form.get('schicht') as string | null) || null;
  const email = String(form.get('email') ?? '').trim();
  const schichtRecord = schichtId ? flow.picks.schicht.recordOf(schichtId) : undefined;

  // Belegung der gewählten Schicht (fest dabei) und vergebene Parkplätze
  const belegt = useRecordCount(flow.port, 'helferanmeldungen', {
    filter: schichtId ? combineFilters(refFilter('schicht', schichtId), tx('r.v_status == \'fest_dabei\'')) : undefined,
    where: a => fieldRef(a, 'schicht') === schichtId && fieldLookup(a, 'status')?.key === 'fest_dabei',
    enabled: Boolean(schichtId),
  });
  const parkBelegt = useRecordCount(flow.port, 'helferanmeldungen', {
    filter: schichtId
      ? combineFilters(refFilter('schicht', schichtId), tx('r.v_status == \'fest_dabei\''), tx('r.v_parkplatz_benoetigt == True'))
      : undefined,
    where: a =>
      fieldRef(a, 'schicht') === schichtId &&
      fieldLookup(a, 'status')?.key === 'fest_dabei' &&
      a.fields.parkplatz_benoetigt === true,
    enabled: Boolean(schichtId),
  });

  // Hinweis: gleiche Person, gleicher Tag, andere Schicht
  const safeEmail = email.includes("'") || email.includes('\\') ? '' : email;
  const eigene = useLiveList(flow.port, 'helferanmeldungen', {
    intervalMs: 0,
    enabled: Boolean(safeEmail),
    list: { filter: `r.v_email == '${safeEmail}'`, limit: 50 },
  });
  const schichten = useLiveList(flow.port, 'schichten', { intervalMs: 0, enabled: Boolean(safeEmail && schichtId) });
  const gewaehlterTag = dayOf(schichtRecord ? fieldDate(schichtRecord, 'beginn') : null);
  const konflikte = gewaehlterTag
    ? eigene.records.flatMap(a => {
        const sid = fieldRef(a, 'schicht');
        if (!sid || sid === schichtId) return [];
        const s = schichten.records.find(x => x.id === sid);
        if (!s || dayOf(fieldDate(s, 'beginn')) !== gewaehlterTag) return [];
        return [s];
      })
    : [];

  const benoetigt = schichtRecord ? fieldNumber(schichtRecord, 'benoetigte_helfer') : null;
  const parkplaetze = schichtRecord ? fieldNumber(schichtRecord, 'parkplaetze') : null;
  const freiePlaetze = benoetigt != null && belegt.count != null ? benoetigt - belegt.count : null;
  const freieParkplaetze = parkplaetze != null && parkBelegt.count != null ? parkplaetze - parkBelegt.count : null;
  const voll = freiePlaetze != null && freiePlaetze <= 0;

  const kapazitaet = (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
        <IconUsers size={20} className="shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <div className="text-sm text-muted-foreground">{tx('Freie Plätze')}</div>
          <div className={voll ? 'font-semibold text-amber-700' : 'font-semibold text-foreground'}>
            {freiePlaetze == null ? '…' : voll ? tx('Voll – Warteliste') : tx`${freiePlaetze} von ${benoetigt ?? 0}`}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
        <IconCar size={20} className="shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <div className="text-sm text-muted-foreground">{tx('Freie Parkplätze')}</div>
          <div className="font-semibold text-foreground">
            {freieParkplaetze == null ? '…' : tx`${Math.max(freieParkplaetze, 0)} von ${parkplaetze ?? 0}`}
          </div>
        </div>
      </div>
    </div>
  );

  const hinweis =
    konflikte.length > 0 ? (
      <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-100 p-4 text-amber-800">
        <IconAlertTriangle size={20} className="mt-0.5 shrink-0" />
        <div className="min-w-0 text-sm">
          {tx('Diese Person hat am selben Tag schon eine andere Schicht:')}{' '}
          {konflikte
            .map(s => {
              const b = fieldDate(s, 'beginn');
              return `${fieldLookup(s, 'schichtart')?.label ?? ''}${b ? ` (${format(parseISO(b), 'HH:mm')})` : ''}`;
            })
            .join(', ')}
          . {tx('Eintragen ist trotzdem möglich.')}
        </div>
      </div>
    ) : null;

  const schichtTitel = schichtId ? (flow.picks.schicht.labelOf(schichtId) ?? '') : '';

  return (
    <IntentWizardShell
      title={tx('Helfer anmelden')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Trage einen Helfer direkt auf dem Festplatz für eine Schicht ein.'),
        needs: [tx('Schicht'), tx('E-Mail-Adresse des Helfers')],
      }}
    >
      <WizardStep label={tx('Schicht')} description={tx('Für welche Schicht soll der Helfer eingetragen werden?')}>
        <EntitySelectStep
          {...flow.picks.schicht.select}
          {...flow.pick('schicht')}
          searchPlaceholder={tx('Schicht suchen …')}
        />
      </WizardStep>

      <WizardStep
        label={tx('Frühere Anmeldung')}
        description={tx('War der Helfer schon einmal dabei? Dann wähle die Anmeldung – sonst überspringe den Schritt.')}
        needs={['schicht']}
      >
        <div className="space-y-4">
          {kapazitaet}
          <EntitySelectStep
            {...flow.picks.fruehere_anmeldung.select}
            {...flow.pick('fruehere_anmeldung')}
            searchPlaceholder={tx('Name oder E-Mail …')}
            create={false}
            emptyText={tx('Noch keine frühere Anmeldung vorhanden – weiter mit „Weiter“.')}
          />
          <StepNav onBack={() => setStep(1)} onNext={() => flow.validateStep(2)} nextStepLabel={tx('Daten prüfen')} />
        </div>
      </WizardStep>

      <WizardStep
        label={tx('Daten')}
        description={tx('E-Mail-Adresse prüfen oder eintragen.')}
        needs={['schicht']}
      >
        <div className="space-y-4">
          <Bound form={form} name="email" />
          {hinweis}
          <StepNav onBack={() => setStep(2)} onNext={() => flow.validateStep(3)} nextStepLabel={tx('Prüfen')} />
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <div className="space-y-4">
            {hinweis}
            <SummaryStep
              forms={flow.formList}
              submit={flow.submit}
              items={[
                {
                  key: 'platzstatus',
                  label: tx('Status'),
                  value: voll ? tx('Warteliste') : tx('Fest dabei'),
                },
                {
                  key: 'parkplatzstatus',
                  label: tx('Parkplätze frei'),
                  value:
                    freieParkplaetze == null
                      ? '—'
                      : freieParkplaetze > 0
                        ? tx`Ja (${freieParkplaetze})`
                        : tx('Nein'),
                },
                { key: 'schichtinfo', label: tx('Schicht'), value: schichtTitel || '—' },
              ]}
              whatHappensNext={
                voll
                  ? tx('Die Schicht ist voll – die Anmeldung kommt auf die Warteliste.')
                  : tx('Der Helfer ist danach fest für die Schicht eingetragen.')
              }
            />
          </div>
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Weiteren Helfer anmelden') },
            { label: tx('Von der Warteliste nachrücken lassen'), href: '#/intents/warteliste-nachruecken' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
