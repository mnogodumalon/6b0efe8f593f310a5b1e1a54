import type { Helferanmeldungen } from './app';

export type EnrichedHelferanmeldungen = Helferanmeldungen & {
  schichtName: string;
  fruehere_anmeldungName: string;
};
