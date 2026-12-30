/**
 * Builds packages/app/src/data/powder-fits.json, the powder fits the app's BI Verified engine applies,
 * from two sources:
 *
 * - the BallisticaInterna reference's shipped fits: `data/fits-shipped.json` (the values, per measured
 *   set and powder) joined with `data/powders.csv` (the `fit_status` note and the sources). Only the
 *   corpus's covered powders are ported — the ones a load in Giovanni's corpus actually carries (the
 *   rest of BI's 46 have no load to apply to). The PORT table below names each: the product name the
 *   corpus loads carry (GRT's naming, e.g. Lovex's `-02` suffix) against the key BI fits under. A load
 *   matches on `product` or on any `alias`, both exact after the maker.
 * - the fits made from the pressure study's published conditions: the JSON files
 *   `tools/data/fit-powders.ts` writes into `tools/data/fit-powders/` — one per powder, each carrying
 *   the fitted values, the provenance (the sets the conditions come from) and the check statistics.
 *
 * Run with an official Node 24:
 *
 *     node tools/data/build-powder-fits.ts [reference data folder]
 *
 * The reference data folder defaults to the workspace's read-only clone
 * (`../../upstream/ballistica-interna/data`, the workspace root beside this repository).
 *
 * The values are copied verbatim from the fit file each record names; the port changes no number
 * (docs/MODEL.md upstream: a fit must follow from the data it ships with, and the fit file is that data).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const REFERENCE = join(import.meta.dirname, '../../../upstream/ballistica-interna/data');
const STUDY_FOLDER = join(import.meta.dirname, 'fit-powders');
const OUTPUT = join(import.meta.dirname, '../../packages/app/src/data/powder-fits.json');

/** One corpus powder and the shipped fit it takes. */
interface Port {
  maker: string;
  /** The product name the corpus loads carry, GRT's naming. */
  product: string;
  /** The set the fit came from, and the key BI fits it under. */
  set: string;
  key: string;
}

const PORT: readonly Port[] = [
  { maker: 'Norma', product: '203B', set: 'sax', key: '203B' },
  { maker: 'Norma', product: '202', set: 'sax', key: '202' },
  { maker: 'Norma', product: '201', set: 'sax', key: '201' },
  { maker: 'Norma', product: '200', set: 'sax', key: '200' },
  { maker: 'Norma', product: 'URP', set: 'sax', key: 'URP' },
  { maker: 'Lovex', product: 'S070-02', set: 'lovex', key: 'S070' },
  { maker: 'Lovex', product: 'S060-02', set: 'lovex', key: 'S060' },
  { maker: 'Vihtavuori', product: 'N110', set: 'v-vihtavuori+sax', key: 'N110' },
  { maker: 'Vihtavuori', product: 'N150', set: 'v-vihtavuori+sax', key: 'N150' },
  { maker: 'Vihtavuori', product: 'N540', set: 'v-vihtavuori+sax', key: 'N540' },
  { maker: 'Vihtavuori', product: 'N550', set: 'v-vihtavuori+sax', key: 'N550' },
];

/** One bundled fit record, as the app's state/powder-fits.ts reads it. */
interface FitRecord {
  maker: string;
  product: string;
  aliases?: string[];
  set: string;
  source: string;
  fitStatus: string;
  sources: string;
  Ba: number;
  a0: number;
  z1: number;
  z2: number;
  Qex: number;
  kappa: number;
  materialDensity: number;
  bulkDensity: number;
  handgunShare: number;
  scoreCheck: number;
  loadsFit: number;
  loadsCheck: number;
}

interface ShippedFit {
  Ba: number;
  a0: number;
  z1: number;
  z2: number;
  Qex: number;
  kappa: number;
  materialDensity: number;
  bulkDensity: number;
  maker: string;
  handgun_share: number;
  score_check: number;
  loads_fit: number;
  loads_check: number;
}

interface FitsFile {
  fits: Record<string, Record<string, ShippedFit>>;
  source: Record<string, Record<string, string>>;
}

/** The CSV's row for a powder: `fit_status` and the sources, by maker and product name. */
function csvRows(path: string): Map<string, { fitStatus: string; sources: string }> {
  const rows = new Map<string, { fitStatus: string; sources: string }>();
  const lines = readFileSync(path, 'utf8').trim().split('\n');
  const head = lines[0]!.split(',');
  for (const line of lines.slice(1)) {
    // The CSV quotes fields carrying commas; the naive split suffices for the two columns read here.
    const fields = line.match(/("[^"]*"|[^,]*)(,|$)/g)!.map((x) => x.replace(/,$/, '').replace(/^"|"$/g, ''));
    const record = Object.fromEntries(head.map((h, i) => [h, fields[i] ?? '']));
    rows.set(`${record.mname}\u0000${record.pname}`, { fitStatus: record.fit_status ?? '', sources: record.source ?? '' });
  }
  return rows;
}

/** The fit documents tools/data/fit-powders.ts wrote from the study's published conditions. */
interface StudyFitDocument {
  powder: { maker: string; product: string };
  sets: string[];
  fit: {
    fold: number;
    Ba: number;
    a0: number;
    z1: number;
    z2: number;
    Qex: number;
    kappa: number;
    materialDensity: number;
    bulkDensity: number;
    scoreCheck: number;
    handgunShare: number;
    loadsFit: number;
    loadsCheck: number;
  };
}

function studyFits(): FitRecord[] {
  return readdirSync(STUDY_FOLDER)
    .filter((name) => name.endsWith('-fit.json'))
    .sort()
    .map((name) => {
      const document = JSON.parse(readFileSync(join(STUDY_FOLDER, name), 'utf8')) as StudyFitDocument;
      const { powder, fit } = document;
      return {
        maker: powder.maker,
        product: powder.product,
        set: document.sets.join('+'),
        source: `tools/data/fit-powders/${name}`,
        fitStatus: `fitted: the study's published conditions (peak pressure and velocity), fold ${fit.fold} held out`,
        sources: 'grt-pressure-study; ballisticainterna-fit',
        Ba: fit.Ba,
        a0: fit.a0,
        z1: fit.z1,
        z2: fit.z2,
        Qex: fit.Qex,
        kappa: fit.kappa,
        materialDensity: fit.materialDensity,
        bulkDensity: fit.bulkDensity,
        handgunShare: fit.handgunShare,
        scoreCheck: fit.scoreCheck,
        loadsFit: fit.loadsFit,
        loadsCheck: fit.loadsCheck,
      };
    });
}

const reference = process.argv[2] ?? REFERENCE;
const shipped = JSON.parse(readFileSync(join(reference, 'fits-shipped.json'), 'utf8')) as FitsFile;
const csv = csvRows(join(reference, 'powders.csv'));

const ported: FitRecord[] = PORT.map(({ maker, product, set, key }) => {
  const fit = shipped.fits[set]?.[key];
  if (fit === undefined) throw new Error(`${maker} ${product}: no fit ${set}/${key} in fits-shipped.json`);
  if (fit.maker !== maker) throw new Error(`${maker} ${product}: the fit says ${fit.maker}`);
  const row = csv.get(`${maker}\u0000${key}`);
  if (row === undefined) throw new Error(`${maker} ${product}: no row ${key} in powders.csv`);
  return {
    maker,
    product,
    ...(product === key ? {} : { aliases: [key] }),
    set,
    source: shipped.source[set]?.[key] ?? '',
    fitStatus: row.fitStatus,
    sources: row.sources,
    Ba: fit.Ba,
    a0: fit.a0,
    z1: fit.z1,
    z2: fit.z2,
    Qex: fit.Qex,
    kappa: fit.kappa,
    materialDensity: fit.materialDensity,
    bulkDensity: fit.bulkDensity,
    handgunShare: fit.handgun_share,
    scoreCheck: fit.score_check,
    loadsFit: fit.loads_fit,
    loadsCheck: fit.loads_check,
  };
});

const fits = [...ported, ...studyFits()].sort((a, b) => a.maker.localeCompare(b.maker) || a.product.localeCompare(b.product));

const document = {
  note:
    "The powder fits the BI Verified engine applies: when the engine is BI Verified and a load's powder matches a record by maker " +
    'and product (or alias), the engine simulates with these burn values instead of the load\'s own GRT powder parameters. GRT ' +
    'Traditional keeps the load\'s parameters — the fits were validated on BI\'s solver. Two provenances, named by each record\'s ' +
    'source: BallisticaInterna\'s shipped fits (upstream data/fits-shipped.json, docs/MODEL.md) and the fits made from the pressure ' +
    'study\'s published conditions (tools/data/fit-powders.ts). Values verbatim from the fit file named; made by ' +
    'tools/data/build-powder-fits.ts.',
  fits,
};

writeFileSync(OUTPUT, `${JSON.stringify(document, null, 2)}\n`);
console.log(`${fits.length} fits (${ported.length} shipped, ${fits.length - ported.length} from the study) → ${OUTPUT}`);