import { useMemo, useState } from 'react';
import { format, isSameDay, parseISO } from 'date-fns';
import { IconAlertTriangle, IconCar, IconClock, IconPlus, IconUsers, IconUserPlus } from '@tabler/icons-react';
import type { DashboardData } from '@/hooks/useDashboardData';
import { useEntityCrud } from '@/components/EntityCrud';
import { flowActionFor, countOf } from '@/config/plan';
import type { Schichten } from '@/types/app';
import type { EnrichedHelferanmeldungen } from '@/types/enriched';
import { extractRecordId } from '@/services/livingAppsService';
import { lookupKey } from '@/lib/formatters';
import { tx, appLabel, dateFnsLocale } from '@/i18n';
import { useClock, gruss, namen } from '@/lib/polish';
import { DashboardGrid } from '@/components/DashboardGrid';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { WorkList } from '@/components/WorkList';
import { HeroBanner } from '@/components/HeroBanner';
import { Button } from '@/components/ui/button';

type Filter = 'all' | 'open' | 'waitlist' | 'parking';

interface ShiftStat {
  shift: Schichten;
  fest: number;
  wait: number;
  needed: number;
  open: number;
  parkTotal: number;
  parkFree: number;
}

export default function DashboardOverview({ data }: { data: DashboardData }) {
  const { schichten, helferanmeldungen } = data;
  const clock = useClock();
  const [filter, setFilter] = useState<Filter>('all');

  const stats = useMemo<ShiftStat[]>(() => {
    const list = schichten.map((shift) => {
      const mine = helferanmeldungen.filter((a) => extractRecordId(a.fields.schicht) === shift.record_id);
      const fest = mine.filter((a) => lookupKey(a.fields.status) === 'fest_dabei');
      const wait = mine.filter((a) => lookupKey(a.fields.status) === 'warteliste');
      const needed = shift.fields.benoetigte_helfer ?? 0;
      const parkTotal = shift.fields.parkplaetze ?? 0;
      const parkUsed = fest.filter((a) => a.fields.parkplatz_benoetigt).length;
      return {
        shift,
        fest: fest.length,
        wait: wait.length,
        needed,
        open: Math.max(0, needed - fest.length),
        parkTotal,
        parkFree: Math.max(0, parkTotal - parkUsed),
      };
    });
    return list.sort((a, b) => (a.shift.fields.beginn ?? '').localeCompare(b.shift.fields.beginn ?? ''));
  }, [schichten, helferanmeldungen]);

  const statById = useMemo(() => new Map(stats.map((s) => [s.shift.record_id, s])), [stats]);

  const crud = useEntityCrud(data, {
    footer: (top) => {
      if (top.type !== 'helferanmeldungen') return undefined;
      if (lookupKey(top.record.fields.status) !== 'warteliste') return undefined;
      const go = flowActionFor('helferanmeldungen', 'status', top.record.record_id, 'fest_dabei');
      return go ? { label: tx('Von der Warteliste nachrücken lassen'), onClick: go } : undefined;
    },
  });
  const enriched = crud.enriched.helferanmeldungen;

  const shiftName = (s: Schichten) =>
    `${s.fields.schichtart?.label ?? ''} · ${s.fields.beginn ? format(parseISO(s.fields.beginn), 'EE dd.MM. HH:mm', { locale: dateFnsLocale() }) : ''}`;

  const waiting = enriched.filter((a) => lookupKey(a.fields.status) === 'warteliste');
  const promotable = waiting.filter((a) => {
    const st = statById.get(extractRecordId(a.fields.schicht) ?? '');
    return st && st.open > 0;
  });
  const totalOpen = stats.reduce((n, s) => n + s.open, 0);
  const parkingFull = stats.filter((s) => s.parkTotal > 0 && s.parkFree === 0);
  const upcoming = stats.filter((s) => !s.shift.fields.ende || parseISO(s.shift.fields.ende) >= clock);

  const visible = stats.filter((s) => {
    if (filter === 'open') return s.open > 0;
    if (filter === 'waitlist') return s.wait > 0;
    if (filter === 'parking') return s.parkTotal > 0 && s.parkFree === 0;
    return true;
  });

  const recent = [...enriched]
    .sort((a, b) => (b.fields.eintragungsdatum ?? '').localeCompare(a.fields.eintragungsdatum ?? ''))
    .slice(0, 5);

  const personName = (a: EnrichedHelferanmeldungen) =>
    `${a.fields.vorname ?? ''} ${a.fields.nachname ?? ''}`.trim();

  const nextToday = stats.find((s) => s.shift.fields.beginn && isSameDay(parseISO(s.shift.fields.beginn), clock));
  const context = (() => {
    if (schichten.length === 0) return tx('Lege die erste Schicht an, dann können sich Helfer eintragen.');
    if (promotable.length > 0)
      return tx`${namen(promotable.map((a) => a.fields.vorname ?? ''))} könnten von der Warteliste nachrücken.`;
    if (waiting.length > 0)
      return tx`${namen(waiting.map((a) => a.fields.vorname ?? ''))} warten auf einen Platz.`;
    if (nextToday) return tx`Heute startet ${nextToday.shift.fields.schichtart?.label ?? ''} — ${countOf('helferanmeldungen', nextToday.fest, appLabel('helferanmeldungen'))} fest dabei.`;
    const nextOpen = upcoming.find((s) => s.open > 0);
    if (nextOpen) return tx`${nextOpen.shift.fields.schichtart?.label ?? ''} sucht noch ${nextOpen.open} Helfer.`;
    return tx('Alle Schichten sind besetzt.');
  })();

  const toggle = (f: Filter) => setFilter((cur) => (cur === f ? 'all' : f));

  const hero =
    promotable.length > 0 ? (
      (() => {
        const first = promotable[0];
        const go = flowActionFor('helferanmeldungen', 'status', first.record_id, 'fest_dabei');
        return (
          <HeroBanner
            icon={<IconAlertTriangle size={18} />}
            action={
              go
                ? { label: tx('Nachrücken lassen'), onClick: go }
                : { label: tx('Anzeigen'), onClick: () => crud.helferanmeldungen.openDetail(first) }
            }
          >
            <b>{namen(promotable.map((a) => a.fields.vorname ?? ''))}</b>{' '}
            {tx('stehen auf der Warteliste, obwohl in der Schicht noch Plätze frei sind.')}
          </HeroBanner>
        );
      })()
    ) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{gruss(clock)}</h1>
          <p className="text-muted-foreground">{context}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href="#/intents/helfer-anmelden">
              <IconUserPlus size={16} className="shrink-0" />
              {tx('Helfer anmelden')}
            </a>
          </Button>
          {waiting.length > 0 && (
            <Button asChild variant="outline">
              <a href="#/intents/warteliste-nachruecken">
                <IconUsers size={16} className="shrink-0" />
                {tx('Warteliste nachrücken')}
              </a>
            </Button>
          )}
          {crud.schichten.canWrite && (
            <Button onClick={() => crud.schichten.openCreate({})}>
              <IconPlus size={16} className="shrink-0" />
              {tx('Neue Schicht')}
            </Button>
          )}
        </div>
      </div>

      <DashboardGrid
        variant="split"
        hero={hero}
        kpis={
          <StatStrip>
            <StatStripItem
              title={tx('Freie Helferplätze')}
              value={totalOpen}
              icon={<IconUsers size={16} />}
              onClick={() => toggle('open')}
              active={filter === 'open'}
            />
            <StatStripItem
              title={tx('Schichten mit Warteliste')}
              value={stats.filter((s) => s.wait > 0).length}
              icon={<IconClock size={16} />}
              tone={stats.some((s) => s.wait > 0) ? 'warning' : 'default'}
              onClick={() => toggle('waitlist')}
              active={filter === 'waitlist'}
            />
            <StatStripItem
              title={tx('Parkplätze voll')}
              value={parkingFull.length}
              icon={<IconCar size={16} />}
              onClick={() => toggle('parking')}
              active={filter === 'parking'}
            />
          </StatStrip>
        }
        primary={
          <div className="rounded-xl border bg-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <h2 className="font-semibold">{tx('Schichten & Besetzung')}</h2>
              {filter !== 'all' && (
                <Button size="sm" variant="ghost" onClick={() => setFilter('all')}>
                  {tx('Filter zurücksetzen')}
                </Button>
              )}
            </div>
            {visible.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">
                {schichten.length === 0 ? tx('Noch keine Schichten angelegt.') : tx('Keine Schicht passt zum Filter.')}
              </div>
            ) : (
              <ul className="divide-y">
                {visible.map((s) => {
                  const pct = s.needed > 0 ? Math.min(100, Math.round((s.fest / s.needed) * 100)) : 0;
                  const full = s.open === 0 && s.needed > 0;
                  return (
                    <li key={s.shift.record_id}>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => crud.schichten.openDetail(s.shift)}
                        onKeyDown={(e) => { if (e.key === 'Enter') crud.schichten.openDetail(s.shift); }}
                        className="w-full cursor-pointer space-y-2 px-4 py-3 text-left hover:bg-muted/50"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="min-w-0 truncate font-medium">{shiftName(s.shift)}</span>
                          <span className="text-sm text-muted-foreground">
                            {s.shift.fields.ende ? format(parseISO(s.shift.fields.ende), 'HH:mm') : ''}
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div
                            className={full ? 'h-full bg-emerald-500' : 'h-full bg-primary'}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                          <span>
                            <b>{s.fest}</b> / {s.needed} {tx('Helfer')}
                            {full ? (
                              <span className="ml-1 font-medium text-emerald-600">{tx('besetzt')}</span>
                            ) : (
                              <span className="ml-1 text-muted-foreground">{tx`· ${s.open} frei`}</span>
                            )}
                          </span>
                          <span className={s.parkTotal > 0 && s.parkFree === 0 ? 'font-medium text-amber-600' : 'text-muted-foreground'}>
                            <IconCar size={14} className="mr-1 inline shrink-0" />
                            {tx`${s.parkFree} von ${s.parkTotal} Parkplätzen frei`}
                          </span>
                          {s.wait > 0 && (
                            <span className="font-medium text-amber-600">{tx`${s.wait} auf der Warteliste`}</span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        }
        aside={
          <>
            <WorkList
              title={tx('Warteliste')}
              icon={<IconClock size={16} />}
              items={waiting.map((a) => {
                const st = statById.get(extractRecordId(a.fields.schicht) ?? '');
                const go = st && st.open > 0 ? flowActionFor('helferanmeldungen', 'status', a.record_id, 'fest_dabei') : null;
                return {
                  id: a.record_id,
                  title: personName(a),
                  secondLine: (
                    <>
                      <span className="font-medium text-amber-600">{tx('Warteliste')}</span>
                      <span className="text-muted-foreground"> · {a.schichtName}</span>
                    </>
                  ),
                  action: go ? { label: tx('Nachrücken'), onClick: go } : undefined,
                };
              })}
              onItemClick={(id) => {
                const r = enriched.find((x) => x.record_id === id);
                if (r) crud.helferanmeldungen.openDetail(r);
              }}
              empty={{ text: tx('Niemand wartet — alle Anmeldungen sind fest.') }}
            />
            <WorkList
              title={tx('Zuletzt angemeldet')}
              icon={<IconUserPlus size={16} />}
              items={recent.map((a) => ({
                id: a.record_id,
                title: personName(a),
                secondLine: (
                  <>
                    <span className={lookupKey(a.fields.status) === 'warteliste' ? 'font-medium text-amber-600' : 'font-medium text-emerald-600'}>
                      {a.fields.status?.label}
                    </span>
                    <span className="text-muted-foreground"> · {a.schichtName}</span>
                  </>
                ),
              }))}
              onItemClick={(id) => {
                const r = enriched.find((x) => x.record_id === id);
                if (r) crud.helferanmeldungen.openDetail(r);
              }}
              empty={{
                text: tx('Noch keine Anmeldungen.'),
                action: crud.helferanmeldungen.canWrite
                  ? { label: tx('Helfer erfassen'), onClick: () => crud.helferanmeldungen.openCreate({}) }
                  : undefined,
              }}
            />
          </>
        }
      />
      {crud.surfaces}
    </div>
  );
}
