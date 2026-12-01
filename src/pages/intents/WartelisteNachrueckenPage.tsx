/**
 * Von der Warteliste nachrücken lassen — 3-Schritt-Wizard.
 * Steps: 1) Schicht wählen und freie Plätze sehen → 2) Wartelisten-Anmeldung dieser Schicht auswählen → 3) Nachrücken bestätigen.
 * Reads: schichten, helferanmeldungen (Belegung je Schicht). Writes: helferanmeldungen (status → fest_dabei, Undo → warteliste).
 * Composes: IntentWizardShell, EntitySelectStep, StepNav, SummaryStep, SuccessStep.
 */
import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IconCheck, IconUsers } from '@tabler/icons-react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldLookup, fieldNumber, fieldDate, fieldRef, useLiveList } from '@/lib/journey';
import type { JourneyRecord } from '@/lib/journey';
import { useWartelisteNachrueckenFlow } from '@/lib/journey/flows/WartelisteNachruecken';
import { tx } from '@/i18n';

function when(r: JourneyRecord): string {
  const s = fieldDate(r, 'beginn');
  const e = fieldDate(r, 'ende');
  if (!s) return '';
  try {
    const start = format(parseISO(s), 'dd.MM.yyyy HH:mm');
    return e ? `${start} – ${format(parseISO(e), 'HH:mm')}` : start;
  } catch {
    return s;
  }
}

export default function WartelisteNachrueckenPage() {
  const [step, setStep] = useState(1);
  const [schichtId, setSchichtId] = useState<string | null>(null);

  const flow = useWartelisteNachrueckenFlow({
    steps: { helferanmeldungen: 2 },
    items: {
      helferanmeldungen: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: [fieldText(r, 'handy'), fieldDate(r, 'eintragungsdatum') ? format(parseISO(fieldDate(r, 'eintragungsdatum') as string), 'dd.MM.yyyy HH:mm') : '']
          .filter(Boolean)
          .join(' · '),
      }),
    },
    where: {
      helferanmeldungen: r =>
        fieldLookup(r, 'status')?.key === 'warteliste' && (!schichtId || fieldRef(r, 'schicht') === schichtId),
    },
  });

  const schichten = useLiveList(flow.port, 'schichten', { intervalMs: 0 });
  const anmeldungen = useLiveList(flow.port, 'helferanmeldungen', { intervalMs: 0 });

  const stats = useMemo(() => {
    const m = new Map<string, { fest: number; wait: number }>();
    for (const a of anmeldungen.records) {
      const sid = fieldRef(a, 'schicht');
      if (!sid) continue;
      const cur = m.get(sid) ?? { fest: 0, wait: 0 };
      const key = fieldLookup(a, 'status')?.key;
      if (key === 'fest_dabei') cur.fest += 1;
      else if (key === 'warteliste') cur.wait += 1;
      m.set(sid, cur);
    }
    return m;
  }, [anmeldungen.records]);

  const sorted = useMemo(
    () => [...schichten.records].sort((a, b) => (fieldDate(a, 'beginn') ?? '').localeCompare(fieldDate(b, 'beginn') ?? '')),
    [schichten.records],
  );

  const chosen = sorted.find(s => s.id === schichtId);
  const chosenStats = chosen ? stats.get(chosen.id) ?? { fest: 0, wait: 0 } : null;
  const chosenFree = chosen && chosenStats ? (fieldNumber(chosen, 'benoetigte_helfer') ?? 0) - chosenStats.fest : 0;

  const nextBlock = (): string | boolean => {
    if (!chosen) return tx('Bitte wähle zuerst eine Schicht.');
    if (chosenFree <= 0) return tx('In dieser Schicht ist kein Platz frei.');
    if ((chosenStats?.wait ?? 0) === 0) return tx('Für diese Schicht steht niemand auf der Warteliste.');
    return true;
  };

  return (
    <IntentWizardShell
      title={tx('Von der Warteliste nachrücken lassen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      loading={schichten.loading && !schichten.loaded}
      intro={{
        description: tx('Ein Platz ist frei geworden — setze einen Helfer von der Warteliste auf „Fest dabei“.'),
        needs: [tx('Die Schicht mit dem freien Platz')],
      }}
    >
      <WizardStep label={tx('Schicht')} description={tx('Wähle die Schicht, in der ein Platz frei geworden ist.')}>
        <div className="space-y-3">
          {sorted.length === 0 && (
            <p className="text-sm text-muted-foreground">{tx('Es gibt noch keine Schichten.')}</p>
          )}
          {sorted.map(s => {
            const st = stats.get(s.id) ?? { fest: 0, wait: 0 };
            const need = fieldNumber(s, 'benoetigte_helfer') ?? 0;
            const free = need - st.fest;
            const active = s.id === schichtId;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSchichtId(s.id)}
                className={`w-full overflow-hidden rounded-xl border p-4 text-left transition-colors ${
                  active ? 'border-primary bg-primary/10' : 'border-border bg-card hover:bg-muted'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-foreground">
                      {fieldLookup(s, 'schichtart')?.label ?? tx('Schicht')}
                      {fieldText(s, 'beschreibung') ? ` — ${fieldText(s, 'beschreibung')}` : ''}
                    </div>
                    <div className="text-sm text-muted-foreground">{when(s)}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span
                      className={`rounded-full px-2.5 py-1 font-medium ${
                        free > 0 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {free > 0 ? tx`${free} Platz frei` : tx('Voll')}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-muted-foreground">
                      <IconUsers size={14} className="shrink-0" />
                      {tx`${st.fest} von ${need} · ${st.wait} auf Warteliste`}
                    </span>
                    {active && <IconCheck size={18} className="shrink-0 text-primary" />}
                  </div>
                </div>
              </button>
            );
          })}
          <StepNav hideBack onNext={nextBlock} nextStepLabel={tx('Anmeldung wählen')} />
        </div>
      </WizardStep>

      <WizardStep label={tx('Warteliste')} description={tx('Wer soll nachrücken?')}>
        {chosen ? (
          <EntitySelectStep
            {...flow.picks.helferanmeldungen.select}
            {...flow.pick('helferanmeldungen')}
            searchPlaceholder={tx('Name suchen …')}
            emptyText={tx('Für diese Schicht steht niemand auf der Warteliste.')}
          />
        ) : (
          <StepNav onBack={() => setStep(1)} nextDisabled>
            {tx('Dieser Schritt braucht die Auswahl aus Schritt 1.')}
          </StepNav>
        )}
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[
              ...(chosen
                ? [{ key: 'schicht', label: tx('Schicht'), value: `${fieldLookup(chosen, 'schichtart')?.label ?? ''} · ${when(chosen)}` }]
                : []),
              { key: 'neuer_status', label: tx('Neuer Status'), value: tx('Fest dabei') },
            ]}
            whatHappensNext={tx('Der Helfer ist danach fest für die Schicht eingeplant und nicht mehr auf der Warteliste.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          undo={flow.undo}
          next={[
            { label: tx('Helfer anmelden'), href: '#/intents/helfer-anmelden' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
