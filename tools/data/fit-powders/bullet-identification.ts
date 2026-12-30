/**
 * The projectiles the published conditions name, identified against the GRT catalogue.
 *
 * Hodgdon's tables print a bullet as `160 GR. HDY FTX (.308)`: weight, a maker abbreviation, a product
 * abbreviation and the diameter. The reader keeps that string as the condition's projectile key (the
 * seven keys the reader maps to slugs go through the specification table instead, before the pool is
 * ever asked). The table below identifies each printed key once: the unique GRT-catalogue record it
 * names, or — for a bullet the catalogue lacks — the dimensions the maker or the length databases
 * publish.
 *
 * An identification takes the record's length and base (the catalogue carries both) and the published
 * mass and diameter; nothing else is substituted. Where the identification research (JBM Ballistics'
 * length list, the makers' own pages, 2026-12-30) disagrees with the GRT record — and GRT's base codes
 * are known to be sloppy in both directions: the Scirocco II line is all boat-tail yet listed flat,
 * the FTX lever line is flat yet listed boat-tail — the record stands and the finding is noted, so a
 * reader can weigh it. A key the table does not cover is looked up by its exact name in the pool, and
 * failing that the condition is skipped and reported: the fit ships with the data it was fitted on,
 * and a guessed bullet is not data.
 *
 * Maker abbreviations, from the manuals' own keys: HDY Hornady, SFT Swift, NOS Nosler, BAR Barnes,
 * SIE Sierra, SPR Speer, BER Berger, VPR Vapor Trail. Product abbreviations: SCIR Scirocco,
 * AF A-Frame, AB AccuBond, PART Partition, E-TIP E-Tip, HYB Hybrid, GMX GMX, LRX LRX, TTSX/TSX
 * (Barnes' lines), V-MAX, ELD-M, BTHP/HP/SP/SPT (terminals), BT boattail, FB/FN flat, LF (Nosler's
 * BTLF line), TG (Berger's target tip), VTAC V-Tac.
 */
import type { Projectile, ProjectileBase } from '@gordons-legacy/formats';
import { normalisedName, type ComponentPool } from '../../validation/pressure/component-pool.ts';

/** What a printed key identifies, and why. */
export interface Identification {
  /** The unique GRT-catalogue record the key names: the bullet's length and base come from it. */
  catalogue?: { maker: string; product: string };
  /** Or the dimensions the maker or the length databases publish, for a bullet the catalogue lacks. */
  dimensions?: { length: number; base: ProjectileBase; origin: string };
  /** Why this record and not another candidate, where the key alone leaves more than one. */
  note?: string;
}

/** The .224 boat-tail geometry shared by the two match bullets the catalogue lacks: from Hornady
 *  ELD-M 22791 (grt-projectiles), the closest same-caliber, same-family record; the ELD-VT's and the
 *  Scirocco II 62's own tails are not published, and the catalogue's Swift .224 (Scirocco 75) is
 *  listed flat though the whole Scirocco II line is boat-tail. */
const BT_224_MATCH: ProjectileBase = { shape: 'boattail', length: 0.0046, diameterA: 0.0057, diameterB: 0.0045 };
/** The .243 boat-tail geometry for the Vapor Trail V-Tac 103: from Berger Hybrid Target 24433
 *  (grt-projectiles), the closest weight and length among the catalogue's sleek .243 boat-tails;
 *  Vapor Trail publishes no dimensions at all. */
const BT_243_MATCH: ProjectileBase = { shape: 'boattail', length: 0.0054, diameterA: 0.0062, diameterB: 0.005 };

/**
 * The 36 printed keys of the Winchester 748 rows (Hodgdon Annual Manual 2025 and the M1 Garand
 * sheet). Every entry was checked against the catalogue by mass and diameter; the `note` records
 * what disambiguated it and what the identification research found.
 */
const BULLETS: Record<string, Identification> = {
  '55 GR. BAR TSX FB (.224)': {
    dimensions: {
      length: 0.020168, // 0.794 in
      base: { shape: 'flat' },
      origin: 'Barnes TSX FB 30182 (Graf & Sons 0.797 in, Holt\'s 0.794 in); the catalogue lacks it',
    },
    note: 'the catalogue\'s only Barnes 55 gr .224 is the TTSX BT 30187 (0.902 in, boat-tail) — a different bullet; the key\'s FB is the flat-base TSX, item 30182',
  },
  '55 GR. NOS BT LF (.243)': {
    catalogue: { maker: 'Nosler', product: 'BTLF 45170' },
    note: 'BTLF = Ballistic Tip Lead-Free; the record (55 gr, 0.243 in, 0.953 in, flat) matches the key\'s mass and diameter; nosler.com (2026) lists 45170 as a 105 gr 6mm boat-tail at 0.950 in — the record is the one the key matches',
  },
  '60 GR. SIE HP (.243)': { catalogue: { maker: 'Sierra', product: 'HP 1500' } },
  '62 GR. HDY ELD-VT (.224)': {
    dimensions: {
      length: 0.026568, // 1.046 in
      base: BT_224_MATCH,
      origin: 'Hornady ELD-VT 22762, length JBM Ballistics 1.046 in (spread 1.046–1.054 across sources); the catalogue lacks it — a 2024 product the 2021 GRT database predates',
    },
    note: 'tail geometry from ELD-M 22791, the same family and caliber',
  },
  '62 GR. SFT SCIR (.224)': {
    dimensions: {
      length: 0.023571, // 0.928 in
      base: BT_224_MATCH,
      origin: 'Swift Scirocco II 62 gr .224, length xxlreloading 0.928 in (loaddata.com says 0.96 in; the structured spec sheet is preferred); the catalogue lacks it',
    },
    note: 'tail geometry from ELD-M 22791; the catalogue\'s Scirocco 75 .224 is listed flat though the line is boat-tail',
  },
  '69 GR. SIE TMK (.224)': { catalogue: { maker: 'Sierra', product: 'TMK 7169' } },
  '70 GR. SIE HPBT (.243)': { catalogue: { maker: 'Sierra', product: 'HPBT MK 1505' } },
  '75 GR. HDY ELD-M (.224)': { catalogue: { maker: 'Hornady', product: 'ELD-M 22791' } },
  '75 GR. HDY HP (.243)': { catalogue: { maker: 'Hornady', product: 'HP 2420' } },
  '80 GR. BAR TTSX BT (.243)': { catalogue: { maker: 'Barnes', product: 'TTSX BT 30208' } },
  '80 GR. HDY GMX (.243)': { catalogue: { maker: 'Hornady', product: 'GMX 24370' } },
  '80 GR. SPR SP (.243)': {
    catalogue: { maker: 'Speer', product: 'SP 1211' },
    note: 'the key says SP, not DCSP; both are the same length',
  },
  '85 GR. NOS PART (.243)': { catalogue: { maker: 'Nosler', product: 'Partition SP 16314' } },
  '87 GR. HDY BTHP (.243)': { catalogue: { maker: 'Hornady', product: 'BTHP 2442' } },
  '95 GR. HDY V-MAX (.264)': { catalogue: { maker: 'Hornady', product: 'V-MAX 22601' } },
  '95 GR. NOS BT (.243)': {
    catalogue: { maker: 'Nosler', product: 'CT Ballistic Tip 24095' },
    note: 'the key says BT; the other 95 gr candidates are Partitions and Silvertips',
  },
  '100 GR. SPR BT (.243)': { catalogue: { maker: 'Speer', product: 'BTSP 1220' } },
  '103 GR. VPR VTAC (.243)': {
    dimensions: {
      length: 0.030936, // 1.218 in
      base: BT_243_MATCH,
      origin: 'Vapor Trail V-Tac 103 gr 6mm; no source publishes its length (JBM\'s row is blank) — estimated 1.218 in from the Vapor Trail 103 regular, the same design class (JBM)',
    },
    note: 'tail geometry from Berger Hybrid 24433, the closest weight and length among the catalogue\'s .243 boat-tails',
  },
  '107 GR. SIE HPBT (.264)': { catalogue: { maker: 'Sierra', product: 'HPBT MK 1715' } },
  '120 GR. HDY ELD-M (.264)': { catalogue: { maker: 'Hornady', product: 'ELD-M 26175' } },
  '123 GR. SIE HPBT (.264)': { catalogue: { maker: 'Sierra', product: 'HPBT MK 1727' } },
  '125 GR. SIE SPT (.308)': {
    catalogue: { maker: 'Sierra', product: 'SP 2120' },
    note: 'Sierra Pro-Hunter (the retailers\' "SPT"); flat base, as the record says; JBM 0.879 in against the record\'s 0.894 in — the record stands',
  },
  '127 GR. BAR LRX BT (.264)': { catalogue: { maker: 'Barnes', product: 'LRX BT 30228' } },
  '130 GR. NOS AB (.264)': {
    catalogue: { maker: 'Nosler', product: 'AccuBond 56902' },
    note: 'the 130 gr AccuBond; the AccuBond LR is a 129 gr',
  },
  '150 GR. NOS E-TIP (.308)': {
    catalogue: { maker: 'Nosler', product: 'E-Tip 59378' },
    note: 'the E-Tip proper; the E-Tip RN 59451 is the round-nose',
  },
  '160 GR. HDY FTX (.308)': {
    catalogue: { maker: 'Hornady', product: 'FTX 30395' },
    note: '30395 is the 30-30 Win version (JBM 1.131 in, record 1.142 in); 30396 is the Marlin Express version (JBM 1.159 in, record 1.252 in — stale)',
  },
  '180 GR. NOS AB (.338)': {
    catalogue: { maker: 'Nosler', product: 'AccuBond 57625' },
    note: 'the .338 180 AccuBond is 57625 (boat-tail; nosler.com, Midway and JBM all 1.240 in, record 1.232 in); the catalogue\'s second 54374 (.338, 180 gr, flat, 1.240 in) is a duplicate — Nosler lists 54374 as the 8mm 200 gr',
  },
  '185 GR. BAR TSX BT (.338)': {
    catalogue: { maker: 'Barnes', product: 'TSX BT 30408' },
    note: 'the key says BT; the TSX BT 33843 is the flat-base twin of the same length',
  },
  '200 GR. HDY FTX (.358)': {
    catalogue: { maker: 'Hornady', product: 'FTX 35105' },
    note: 'the 35 Rem FTX, the only Hornady 200 gr .358; JBM 1.080 in against the record\'s 1.043 in — the record stands',
  },
  '200 GR. HDY SP (.338)': {
    catalogue: { maker: 'Hornady', product: 'SP 3310' },
    note: 'InterLock SP-RP; no source publishes its length (JBM\'s row is blank; the 1.140 in nearby is the 225 gr round-nose); a ~1.21 in estimate from the 200 gr Spire Point sibling, against the record\'s 1.142 in — the record stands',
  },
  '210 GR. SFT SCIR (.338)': {
    catalogue: { maker: 'Swift', product: 'Scirocco' },
    note: 'JBM 1.393 in, record 1.394 in; the record\'s base is flat though the Scirocco II line is boat-tail — every Swift record in the catalogue is listed flat',
  },
  '215 GR. BER HYB TG (.308)': {
    catalogue: { maker: 'Berger', product: 'Hybrid 30429' },
    note: '30429 is the current part (Berger\'s chart 1.598 in, record 1.602 in); 30423 is the older 50-pack of the same bullet (record 1.567 in — stale)',
  },
  '215 GR. SIE SP (.338)': {
    catalogue: { maker: 'Sierra', product: 'SPBT 2610' },
    note: 'Sierra\'s only 215 gr .338: the GameKing SPBT (boat-tail); the key\'s SP is the line, the 2610 the bullet',
  },
  '225 GR. SFT AF (.338)': { catalogue: { maker: 'Swift', product: 'A-Frame SS' }, note: 'JBM 1.245 in, record 1.244 in' },
  '286 GR. NOS PART (.366)': {
    catalogue: { maker: 'Nosler', product: 'Partition SP 44750' },
    note: 'the catalogue holds code 44750 twice; the SP record (1.378 in) is within 0.003 in of Nosler\'s 1.375 in, the other (1.358 in) is the stale one',
  },
  '300 GR. SFT AF (.366)': { catalogue: { maker: 'Swift', product: 'A-Frame SS' }, note: 'JBM 1.310 in, record 1.311 in' },
};

/** A printed key's weight and diameter, when it follows Hodgdon's `MASS GR. TOKEN (.CAL)` form. */
export function decodePrintedKey(key: string): { massGr: number; diameter: number } | undefined {
  // The caliber prints as `(.308)`: the leading zero is left off, and the figure is inches (0.308 in).
  const m = key.match(/^(\d+(?:\.\d+)?) GR\.\s+(?:.+?)\s+\((\d*\.?\d+)\)$/);
  if (!m) return undefined;
  return { massGr: parseFloat(m[1]!), diameter: parseFloat(m[2]!) * 0.0254 };
}

export type Identified = { found: Projectile; note: string } | { missing: string };

/**
 * The projectile a printed key names, from the table and the catalogue: the record's length and base,
 * the published mass and the key's own diameter. The catalogue lookup checks the record's mass and
 * diameter against the key's figures (±1 % and ±2 %), so a wrong product code cannot slip through on
 * the name alone.
 */
export function identifyProjectile(key: string, mass: number, pool: ComponentPool): Identified {
  const identification = BULLETS[key];
  if (identification === undefined)
    return { missing: `not identified: no table entry, and the pool holds no projectile named "${key}"` };
  const decoded = decodePrintedKey(key);
  if (decoded === undefined) return { missing: `not identified: no diameter in the printed key "${key}"` };
  if (identification.dimensions) {
    const { length, base, origin } = identification.dimensions;
    return {
      found: {
        name: key,
        maker: '',
        product: key,
        lot: '',
        diameter: decoded.diameter,
        mass,
        length,
        base,
        shotStartPressure: 0,
        ubcsCode: '',
      },
      note: origin,
    };
  }
  const { maker, product } = identification.catalogue!;
  const wanted = normalisedName(`${maker} ${product}`);
  const matches = pool.projectiles.filter((entry) => normalisedName(`${entry.value.maker} ${entry.value.product}`) === wanted);
  if (matches.length === 0) return { missing: `no catalogue record for ${maker} ${product}` };
  const sized = matches.filter(
    (entry) => Math.abs(entry.value.mass - mass) / mass < 0.01 && Math.abs(entry.value.diameter - decoded.diameter) / decoded.diameter < 0.02,
  );
  if (sized.length === 0)
    return { missing: `${maker} ${product}: no record within 1 % of the key's ${mass} kg / ${decoded.diameter} m` };
  const lengths = new Set(sized.map((entry) => entry.value.length));
  if (lengths.size > 1)
    return {
      missing: `${maker} ${product}: ${lengths.size} lengths disagree (${[...lengths].map((l) => (l * 39.37).toFixed(3)).join('", "')}")`,
    };
  const found = sized[0]!.value;
  return {
    found: { ...found, name: key, mass, diameter: decoded.diameter },
    note: `${found.maker} ${found.product} (${sized[0]!.origin})${identification.note ? ` — ${identification.note}` : ''}`,
  };
}

/** The table's keys, for the sanity check that every printed key of a run is covered. */
export const identifiedKeys = () => Object.keys(BULLETS);