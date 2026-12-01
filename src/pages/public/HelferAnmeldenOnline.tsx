import { useMemo, useRef, useState } from 'react';
import { IconAlertTriangle, IconCircleCheck, IconClockHour4, IconCar } from '@tabler/icons-react';
import { PublicShell } from '@/components/PublicShell';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep, type SelectItem } from '@/components/blocks/EntitySelectStep';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { Bound } from '@/components/blocks/Bound';
import { LoadProblem } from '@/components/blocks/LoadProblem';
import { tx } from '@/i18n';
import {
  useStepForm, useJourneySubmit, useLiveList, newRecordKey, rememberSubmission,
  rememberOwnRecord, ownRecordIds, fieldLookup, fieldText, fieldNumber, fieldDate, fieldRef,
  type JourneyRecord, type JourneyPort,
} from '@/lib/journey';
import { usePublicPage } from '@/lib/journey/usePublicPage';

const SLUG = 'helfer-anmelden-online';
const MEMORY_KEY = 'helfer-anmelden-online:frueher';
const MEMORY_MAX = 10;
const dayOf = (iso: string | null) => (iso ?? '').split('T')[0];

interface EarlierEntry {
  id: string;
  vorname: string;
  nachname: string;
  handy: string;
  email: string;
  schicht: string;
}

function readEarlier(): EarlierEntry[] {
  try {
    const raw = window.localStorage.getItem(MEMORY_KEY);
    const list = raw ? (JSON.parse(raw) as EarlierEntry[]) : [];
    const mine = new Set(ownRecordIds('helferanmeldungen'));
    return list.filter(e => mine.has(e.id));
  } catch {
    return [];
  }
}

function writeEarlier(entry: EarlierEntry) {
  try {
    const raw = window.localStorage.getItem(MEMORY_KEY);
    const list = raw ? (JSON.parse(raw) as EarlierEntry[]) : [];
    window.localStorage.setItem(MEMORY_KEY, JSON.stringify([entry, ...list.filter(e => e.id !== entry.id)].splice(0, MEMORY_MAX)));
  } catch {
    /* storage full or blocked — the form just stays empty next time */
  }
}

export default function HelferAnmeldenOnline() {
  const pub = usePublicPage(SLUG);
  if (pub.status === 'loading') return <PublicShell loading />;
  if (pub.status !== 'ready' || !pub.port) return <PublicShell unavailable />;
  return (
    <PublicShell title={pub.title || tx('Als Helfer anmelden')} description={pub.description || tx('Trag dich für eine Schicht ein — ganz ohne Login.')}>
      <AnmeldeFlow port={pub.port} />
    </PublicShell>
  );
}

function AnmeldeFlow({ port }: { port: JourneyPort }) {
  const [step, setStep] = useState(1);
  const [earlierPicked, setEarlierPicked] = useState<string | null>(null);
  const [earlier] = useState<EarlierEntry[]>(() => readEarlier());
  const key = useRef(newRecordKey());
  const latest = useRef<{ values: Record<string, unknown>; schichtLabel: string }>({ values: {}, schichtLabel: '' });

  const schichten = useLiveList(port, 'schichten', { intervalMs: 30000 });
  const anmeldungen = useLiveList(port, 'helferanmeldungen', { intervalMs: 30000 });

  const f = useStepForm('helferanmeldungen', {
    fields: ['schicht', 'vorname', 'nachname', 'handy', 'email', 'parkplatz_benoetigt', 'fruehere_anmeldung'],
    required: { schicht: true, vorname: true, nachname: true, handy: true, email: true },
    steps: { schicht: 1, vorname: 2, nachname: 2, handy: 2, email: 2, parkplatz_benoetigt: 2 },
    autoComplete: true,
  });
  const schichtId = typeof f.get('schicht') === 'string' ? (f.get('schicht') as string) : '';
  latest.current = { values: f.values, schichtLabel: f.labels[schichtId] ?? '' };

  const submit = useJourneySubmit(port, [
    {
      key: 'anmeldung', entity: 'helferanmeldungen', form: f, primary: true,
      values: () => ({ client_kennung: key.current }),
    },
  ], {
    draftKey: SLUG,
    onSuccess: result => {
      const id = result.primary.id;
      rememberSubmission('helferanmeldungen', [id], key.current);
      rememberOwnRecord('helferanmeldungen', id);
      const v = latest.current.values;
      writeEarlier({
        id,
        vorname: String(v.vorname ?? ''),
        nachname: String(v.nachname ?? ''),
        handy: String(v.handy ?? ''),
        email: String(v.email ?? ''),
        schicht: latest.current.schichtLabel,
      });
    },
  });

  // places and parking per shift — counted from the anonymous projection, never names
  const stats = useMemo(() => {
    const m = new Map<string, { taken: number; parkTaken: number }>();
    for (const r of anmeldungen.records) {
      const sid = fieldRef(r, 'schicht');
      if (!sid || fieldLookup(r, 'status')?.key !== 'fest_dabei') continue;
      const s = m.get(sid) ?? { taken: 0, parkTaken: 0 };
      s.taken += 1;
      if (r.fields.parkplatz_benoetigt === true) s.parkTaken += 1;
      m.set(sid, s);
    }
    return m;
  }, [anmeldungen.records]);

  const freeOf = (r: JourneyRecord) => {
    const s = stats.get(r.id);
    return {
      places: Math.max(0, (fieldNumber(r, 'benoetigte_helfer') ?? 0) - (s?.taken ?? 0)),
      parking: Math.max(0, (fieldNumber(r, 'parkplaetze') ?? 0) - (s?.parkTaken ?? 0)),
    };
  };

  const titleOf = (r: JourneyRecord) =>
    `${fieldLookup(r, 'schichtart')?.label ?? ''} · ${fieldText(r, 'beginn')} – ${fieldText(r, 'ende')}`;

  const sorted = useMemo(
    () => [...schichten.records].sort((a, b) => (fieldDate(a, 'beginn') ?? '').localeCompare(fieldDate(b, 'beginn') ?? '')),
    [schichten.records],
  );

  const items: SelectItem[] = sorted.map(r => {
    const fr = freeOf(r);
    const desc = fieldText(r, 'beschreibung');
    const places = fr.places > 0 ? tx`${fr.places} Plätze frei` : tx('Warteliste');
    const parking = fr.parking > 0 ? tx`${fr.parking} Parkplätze frei` : tx('keine Parkplätze mehr');
    return {
      id: r.id,
      title: titleOf(r),
      subtitle: desc ? `${places} · ${parking} — ${desc}` : `${places} · ${parking}`,
      status: fr.places > 0 ? { key: 'verfuegbar', label: tx('Plätze frei') } : { key: 'warteliste', label: tx('Warteliste') },
    };
  });

  const picked = sorted.find(r => r.id === schichtId) ?? null;
  const pickedFree = picked ? freeOf(picked) : null;
  const onWaitlist = !!pickedFree && pickedFree.places === 0;
  const parkingGone = !!pickedFree && pickedFree.parking === 0;

  // another shift of this device on the same day (own records only)
  const sameDay = useMemo(() => {
    if (!picked) return null;
    const day = dayOf(fieldDate(picked, 'beginn'));
    if (!day) return null;
    const mine = new Set(ownRecordIds('helferanmeldungen'));
    for (const a of anmeldungen.records) {
      if (!mine.has(a.id)) continue;
      const sid = fieldRef(a, 'schicht');
      if (!sid || sid === picked.id) continue;
      const other = schichten.records.find(s => s.id === sid);
      if (other && dayOf(fieldDate(other, 'beginn')) === day) return other;
    }
    return null;
  }, [picked, anmeldungen.records, schichten.records]);

  const chooseShift = (id: string) => {
    const r = sorted.find(x => x.id === id);
    (f.set as (k: string, v: unknown, l?: string) => void)('schicht', id, r ? titleOf(r) : undefined);
    if (r && freeOf(r).parking === 0) f.set('parkplatz_benoetigt', false);
  };

  const takeEarlier = (id: string) => {
    const e = earlier.find(x => x.id === id);
    if (!e) return;
    setEarlierPicked(id);
    (f.set as (k: string, v: unknown, l?: string) => void)('fruehere_anmeldung', id, `${e.vorname} ${e.nachname}`);
    f.set('vorname', e.vorname);
    f.set('nachname', e.nachname);
    f.set('handy', e.handy);
    f.set('email', e.email);
  };

  const restart = () => {
    key.current = newRecordKey();
    setEarlierPicked(null);
    submit.reset();
    f.reset();
    setStep(1);
  };

  if (!schichten.loaded && schichten.error) return <LoadProblem onRetry={schichten.reload} />;
  if (!anmeldungen.loaded && anmeldungen.error) return <LoadProblem onRetry={anmeldungen.reload} />;

  const statusNote = picked ? (
    onWaitlist ? (
      <div className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-journey-status="warteliste">
        <IconClockHour4 size={20} className="shrink-0" />
        <span>{tx('Alle Plätze dieser Schicht sind vergeben. Du stehst auf der Warteliste und rückst nach, sobald jemand absagt.')}</span>
      </div>
    ) : (
      <div className="flex gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900" data-journey-status="fest">
        <IconCircleCheck size={20} className="shrink-0" />
        <span>{tx('Es ist noch ein Platz frei — du bist fest dabei, sobald das Team deine Anmeldung bestätigt.')}</span>
      </div>
    )
  ) : null;

  const dayNote = sameDay ? (
    <div className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <IconAlertTriangle size={20} className="shrink-0" />
      <span>{tx`Hinweis: Du hast am selben Tag schon eine andere Schicht gebucht (${titleOf(sameDay)}). Du kannst dich trotzdem eintragen.`}</span>
    </div>
  ) : null;

  const wantsParking = f.get('parkplatz_benoetigt') === true;
  const summaryItems = [
    {
      key: 'zusage',
      label: tx('Status'),
      value: onWaitlist ? tx('Warteliste') : tx('Platz frei — fest dabei nach Bestätigung'),
      step: 1,
    },
    {
      key: 'parkplatz-hinweis',
      label: tx('Parkplatz'),
      value: wantsParking ? tx('Ja, am Platz') : parkingGone ? tx('Keiner mehr frei — ohne Parkplatz') : tx('Nein'),
      step: 2,
    },
  ];

  return (
    <IntentWizardShell
      steps={[{ label: tx('Schicht') }, { label: tx('Deine Daten') }, { label: tx('Prüfen') }]}
      currentStep={step}
      onStepChange={setStep}
      back={false}
      forms={[f]}
      draftKey={SLUG}
    >
      {step === 1 && (
        <>
          <EntitySelectStep
            items={items}
            id={f.fieldId('schicht')}
            selectedId={schichtId || null}
            onSelect={chooseShift}
            mode="cards"
            avatar="none"
            columns={1}
            loading={!schichten.loaded || !anmeldungen.loaded}
            emptyText={tx('Im Moment sind keine Schichten ausgeschrieben.')}
          />
          {statusNote}
          <StepNav hideBack onNext={() => f.validate(['schicht'])} nextStepLabel={tx('Deine Daten')} />
        </>
      )}

      {step === 2 && (
        <div className="space-y-4">
          {earlier.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">{tx('Schon einmal geholfen? Frühere Anmeldung dieses Geräts wählen:')}</p>
              <div className="flex flex-col gap-2">
                {earlier.map(e => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => takeEarlier(e.id)}
                    aria-pressed={earlierPicked === e.id}
                    className={`min-h-11 rounded-xl border px-3 py-2 text-left text-sm ${earlierPicked === e.id ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}
                  >
                    <span className="font-medium">{e.vorname} {e.nachname}</span>
                    {e.schicht ? <span className="block text-xs text-muted-foreground">{e.schicht}</span> : null}
                  </button>
                ))}
              </div>
            </div>
          )}
          <Bound form={f} name="vorname" />
          <Bound form={f} name="nachname" />
          <Bound form={f} name="handy" />
          <Bound form={f} name="email" />
          {parkingGone ? (
            <div className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <IconCar size={20} className="shrink-0" />
              <span>{tx('Für diese Schicht sind keine Parkplätze mehr frei. Du kannst dich ohne Parkplatz eintragen.')}</span>
            </div>
          ) : (
            <Bound form={f} name="parkplatz_benoetigt" />
          )}
          {statusNote}
          {dayNote}
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => f.validate(['vorname', 'nachname', 'handy', 'email'])}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      )}

      {step === 3 && !submit.done && (
        <div className="space-y-4">
          {statusNote}
          {dayNote}
          <SummaryStep
            forms={[f]}
            submit={submit}
            items={summaryItems}
            whatHappensNext={tx('Deine Anmeldung wird gespeichert, auch wenn das Netz gerade schlecht ist. Sie wird nicht doppelt gesendet.')}
          />
        </div>
      )}

      {submit.result && (
        <SuccessStep
          result={submit.result}
          forms={[f]}
          title={onWaitlist ? tx('Du stehst auf der Warteliste') : tx('Danke, du bist angemeldet')}
          whatHappensNext={onWaitlist
            ? tx('Wir melden uns, sobald ein Platz frei wird.')
            : tx('Das Team bestätigt deine Anmeldung und meldet sich bei Fragen.')}
          next={[{ label: tx('Weitere Schicht eintragen'), onClick: restart }]}
        />
      )}
    </IntentWizardShell>
  );
}
